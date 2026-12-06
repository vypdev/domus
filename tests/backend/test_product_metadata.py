"""Product metadata preserves literal text, original operations and atomic ownership."""

import sqlite3
from contextlib import closing
from dataclasses import replace
from pathlib import Path

import pytest
from test_activation_compatibility import identity_at
from test_household_commands import Clock
from test_inventory_catalog_storage import register, setup
from test_rewards_storage import command_evidence, race
from test_shared_shopping import queries

from domus.application.inventory import CatalogAction
from domus.domain.errors import (
    Conflict,
    DatabaseRejected,
    Forbidden,
    InvalidInput,
    NotFound,
    StorageFailure,
)
from domus.domain.identity import MAX_REVISION, MemberStatus
from domus.domain.product_metadata import (
    ProductMetadata,
    ProductMetadataChanges,
    product_brand,
    product_description,
    validate_metadata_revision,
)
from domus.domain.storage import Installation, Receipt
from domus.infrastructure import sqlite as storage
from domus.infrastructure.owned_storage import open_storage
from domus.infrastructure.sqlite import SQLiteAudit, SQLiteDatabase, SQLiteOutbox
from domus.infrastructure.sqlite_activation import SQLiteActivation
from domus.infrastructure.sqlite_inventory import SQLiteInventory
from domus.infrastructure.sqlite_receipts import SQLiteReceipts
from domus.infrastructure.sqlite_restoration import SQLiteRestorations
from domus.infrastructure.sqlite_snapshots import SQLiteSnapshots


@pytest.mark.parametrize("value", ["", " ", "\ufeffBrand", "é", "e\u0301", "🧼" * 160])
def test_brand_preserves_literal_admitted_codepoints(value):
    """C01: the bound counts Unicode codepoints without trimming or normalization."""
    assert product_brand(value) == value


@pytest.mark.parametrize(
    "value",
    [None, True, 1, [], "x" * 161, "🧼" * 161, "\ud800", "\udfff", "\u2028", "\u2029"]
    + [chr(code) for code in (*range(32), *range(127, 160))],
)
def test_brand_rejects_wrong_types_controls_and_malformed_unicode(value):
    with pytest.raises(InvalidInput, match="invalid_product_brand"):
        product_brand(value)


@pytest.mark.parametrize(
    "value",
    [
        "",
        "\t\n\r",
        "One\r\nTwo\tThree",
        "🧼" * 1000,
        "<script>literal</script>",
        "\u2028",
        "\u2029",
    ],
)
def test_description_preserves_literal_multiline_text(value):
    """C02: well-formed admitted text remains inert model data, including CRLF."""
    assert product_description(value) == value


@pytest.mark.parametrize(
    "value",
    [None, False, 1, {}, "x" * 1001, "🧼" * 1001, "\ud800", "\udfff"]
    + [chr(code) for code in (*range(32), *range(127, 160)) if code not in (9, 10, 13)],
)
def test_description_rejects_wrong_types_excess_and_prohibited_characters(value):
    with pytest.raises(InvalidInput, match="invalid_product_description"):
        product_description(value)


def test_absence_changes_clears_and_omission_have_independent_monotonic_revisions():
    """C03/C06: omitted values remain literal and a clear does not reset revision."""
    empty = ProductMetadata()
    assert (empty.brand, empty.description, empty.revision) == ("", "", 0)
    first = empty.change(ProductMetadataChanges(description="First\r\nSecond"))
    second = first.change(ProductMetadataChanges(brand="Brand"))
    assert (second.brand, second.description, second.revision) == ("Brand", "First\r\nSecond", 2)
    cleared = second.change(ProductMetadataChanges(brand="", description=""))
    assert cleared == ProductMetadata("", "", 3)
    assert cleared.change(ProductMetadataChanges(brand="New")) == ProductMetadata("New", "", 4)
    assert first == ProductMetadata("", "First\r\nSecond", 1)
    for changes in (ProductMetadataChanges(brand=""), ProductMetadataChanges(description="")):
        with pytest.raises(Conflict, match="inventory_product_metadata_unchanged"):
            empty.change(changes)
    with pytest.raises(InvalidInput, match="invalid_product_metadata_changes"):
        ProductMetadataChanges()
    with pytest.raises(InvalidInput, match="invalid_product_brand"):
        ProductMetadataChanges(brand="\n")
    with pytest.raises(InvalidInput, match="invalid_product_description"):
        ProductMetadataChanges(description="\x00")


@pytest.mark.parametrize("value", [None, True, "0", -1, MAX_REVISION + 1])
def test_metadata_revision_has_its_own_explicit_zero_and_maximum_boundary(value):
    with pytest.raises(InvalidInput, match="invalid_product_metadata_revision"):
        validate_metadata_revision(value)


def test_stored_value_validation_and_revision_exhaustion():
    for value in (0, 1, MAX_REVISION):
        validate_metadata_revision(value)
    with pytest.raises(InvalidInput, match="invalid_product_metadata_revision"):
        ProductMetadata("Brand", "", 0)
    with pytest.raises(InvalidInput, match="invalid_product_brand"):
        ProductMetadata("\t", "", 1)
    with pytest.raises(InvalidInput, match="invalid_product_description"):
        ProductMetadata("", "\x80", 1)
    full = replace(ProductMetadata(), revision=MAX_REVISION)
    with pytest.raises(Conflict, match="inventory_product_metadata_revision_exhausted"):
        full.change(ProductMetadataChanges(brand="New"))
    with pytest.raises(Conflict, match="inventory_product_metadata_unchanged"):
        full.change(ProductMetadataChanges(brand=""))


def current(store, product):
    with store.read() as unit:
        return unit.inventory.metadata("home", product)


def test_selected_default_read_is_lazy_and_does_not_write_or_expand_catalog(tmp_path, monkeypatch):
    """C03/C08: known absence is read-only; legacy page projections do not fan out."""
    _, store, commands = setup(tmp_path)
    product = register(commands)
    counts = command_evidence(store)
    result = queries(commands).metadata(product)
    assert (result.product_id, result.product_name, result.may_manage) == (product, "Oil", True)
    assert (result.brand, result.description, result.revision) == ("", "", "0")
    assert command_evidence(store) == counts
    with closing(sqlite3.connect(store.path)) as db:
        assert db.execute("SELECT COUNT(*) FROM inventory_product_metadata").fetchone() == (0,)
    with pytest.raises(NotFound, match="inventory_product_missing"):
        queries(commands).metadata("foreign-product")
    with monkeypatch.context() as patch:

        def forbidden_fanout(*_):
            raise AssertionError("Catalog reads must not load protected metadata per row")

        patch.setattr(SQLiteInventory, "metadata", forbidden_fanout)
        assert queries(commands).report(limit=25, cursor=None).products[0].product_id == product


def test_changed_only_saves_replay_exact_original_and_preserve_omitted_fields(tmp_path):
    """C03/C05/C08: presence is fingerprinted; old originals survive later revisions."""
    _, store, commands = setup(tmp_path)
    product = register(commands)
    first_changes = ProductMetadataChanges(description="One\r\nTwo\tThree")
    first = commands.update_product_metadata("first", product, 0, first_changes)
    assert first.result.decode() == {
        "product_id": product,
        "brand": "",
        "description": "One\r\nTwo\tThree",
        "revision": "1",
    }
    second = commands.update_product_metadata(
        "second", product, 1, ProductMetadataChanges(brand="🧼")
    )
    assert second.result.decode()["description"] == "One\r\nTwo\tThree"
    assert current(store, product) == ProductMetadata("🧼", "One\r\nTwo\tThree", 2)
    counts = command_evidence(store)
    assert commands.update_product_metadata("first", product, 0, first_changes) == first
    assert (
        commands.original(CatalogAction.UPDATE_PRODUCT_METADATA, "first", commands.actor.current())
        == first
    )
    with pytest.raises(Conflict, match="idempotency_conflict"):
        commands.update_product_metadata(
            "first", product, 0, ProductMetadataChanges(brand="", description="One\r\nTwo\tThree")
        )
    with pytest.raises(Conflict, match="inventory_product_metadata_unchanged"):
        commands.update_product_metadata(
            "unchanged", product, 2, ProductMetadataChanges(brand="🧼")
        )
    with pytest.raises(Conflict, match="revision_conflict"):
        commands.update_product_metadata("stale", product, 1, ProductMetadataChanges(brand="Other"))
    with pytest.raises(NotFound, match="inventory_product_missing"):
        commands.update_product_metadata("foreign", "foreign", 0, ProductMetadataChanges(brand="X"))
    assert command_evidence(store) == counts
    commands.update_product_metadata(
        "clear", product, 2, ProductMetadataChanges(brand="", description="")
    )
    assert current(store, product) == ProductMetadata("", "", 3)
    with closing(sqlite3.connect(store.path)) as db:
        assert db.execute("SELECT COUNT(*) FROM inventory_movements").fetchone() == (0,)
        assert db.execute("SELECT COUNT(*) FROM inventory_effects").fetchone() == (0,)


@pytest.mark.parametrize(
    ("owner", "method"),
    [
        (SQLiteInventory, "save_metadata"),
        (SQLiteReceipts, "add"),
        (SQLiteAudit, "append"),
        (SQLiteOutbox, "append"),
    ],
)
@pytest.mark.parametrize("existing", [False, True])
def test_failure_after_each_real_write_rolls_back_metadata_and_all_evidence(
    tmp_path, monkeypatch, owner, method, existing
):
    """C04: the injected failure follows the real state/evidence mutation."""
    _, store, commands = setup(tmp_path)
    product = register(commands)
    if existing:
        commands.update_product_metadata(
            "seed", product, 0, ProductMetadataChanges(brand="Previous")
        )
    before, counts = current(store, product), command_evidence(store)
    original = getattr(owner, method)
    with monkeypatch.context() as patch:

        def fail_after_write(*args, **kwargs):
            original(*args, **kwargs)
            raise StorageFailure("injected_metadata_failure")

        patch.setattr(owner, method, fail_after_write)
        with pytest.raises(StorageFailure, match="injected_metadata_failure"):
            commands.update_product_metadata(
                "edit", product, before.revision, ProductMetadataChanges(brand="Brand")
            )
    assert current(store, product) == before and command_evidence(store) == counts
    with pytest.raises(NotFound, match="operation_missing"):
        commands.original(CatalogAction.UPDATE_PRODUCT_METADATA, "edit", commands.actor.current())
    saved = commands.update_product_metadata(
        "edit", product, before.revision, ProductMetadataChanges(brand="Brand")
    )
    assert saved.result.decode()["revision"] == str(before.revision + 1)
    assert command_evidence(store) == tuple(n + 1 for n in counts)


def test_revocation_after_live_proof_is_rechecked_inside_the_writer_and_original_read(tmp_path):
    """C07: fresh human proof cannot revive a membership revoked before the transaction."""
    _, store, commands = setup(tmp_path)
    product = register(commands)
    changes = ProductMetadataChanges(brand="Before")
    commands.update_product_metadata("before", product, 0, changes)
    human, counts = commands.actor.current(), command_evidence(store)

    class RevokingHuman:
        def current(self):
            verified = commands.actor.current()
            with store.write() as unit:
                member = unit.members.by_user("home", verified.ha_user_id)
                unit.members.save(
                    replace(member, status=MemberStatus.SUSPENDED, revision=member.revision + 1),
                    member.revision,
                )
            return verified

    revoked = replace(commands, actor=RevokingHuman())
    with pytest.raises(Forbidden, match="permission_denied"):
        revoked.update_product_metadata("after", product, 1, ProductMetadataChanges(brand="After"))
    with pytest.raises(Forbidden, match="permission_denied"):
        commands.original(CatalogAction.UPDATE_PRODUCT_METADATA, "before", human)
    with pytest.raises(Forbidden, match="permission_denied"):
        commands.update_product_metadata("before", product, 0, changes)
    with pytest.raises(Forbidden, match="permission_denied"):
        queries(commands).metadata(product)
    assert current(store, product) == ProductMetadata("Before", "", 1)
    assert command_evidence(store) == counts


def test_independent_writers_admit_one_revision_and_recover_one_original_after_restart(tmp_path):
    """C05/C06: actual independent SQLite connections contend, not simulated revisions."""
    _, store, commands = setup(tmp_path)
    product = register(commands)
    other = replace(commands, transactions=SQLiteDatabase(store.path, store.installation))
    counts = command_evidence(store)
    first, second = race(
        lambda: commands.update_product_metadata(
            "a", product, 0, ProductMetadataChanges(brand="A")
        ),
        lambda: other.update_product_metadata("b", product, 0, ProductMetadataChanges(brand="B")),
    )
    assert sum(isinstance(value, Receipt) for value in (first, second)) == 1
    assert "revision_conflict" in (first, second)
    assert current(store, product).revision == 1
    assert command_evidence(store) == tuple(n + 1 for n in counts)
    left, right = race(
        lambda: commands.update_product_metadata(
            "same", product, 1, ProductMetadataChanges(description="Same")
        ),
        lambda: other.update_product_metadata(
            "same", product, 1, ProductMetadataChanges(description="Same")
        ),
    )
    assert left == right and isinstance(left, Receipt)
    store.initialize(require_existing=True)
    assert (
        other.original(CatalogAction.UPDATE_PRODUCT_METADATA, "same", commands.actor.current())
        == left
    )
    assert current(store, product).description == "Same"


def test_adapter_cas_rejects_missing_stale_or_nonconsecutive_revision_without_overwrite(tmp_path):
    _, store, commands = setup(tmp_path)
    product = register(commands)
    with store.write() as unit:
        for value, expected in [(ProductMetadata("B", "", 2), 0), (ProductMetadata("B", "", 2), 1)]:
            with pytest.raises(Conflict, match="revision_conflict"):
                unit.inventory.save_metadata("home", product, value, expected)
        unit.inventory.save_metadata("home", product, ProductMetadata("A", "", 1), 0)
        with pytest.raises(Conflict, match="revision_conflict"):
            unit.inventory.save_metadata("home", product, ProductMetadata("B", "", 1), 0)
        with pytest.raises(Conflict, match="revision_conflict"):
            unit.inventory.save_metadata("home", product, ProductMetadata("B", "", 3), 2)
    assert current(store, product) == ProductMetadata("A", "", 1)


def test_restoration_retains_historical_original_without_reenacting_metadata(tmp_path):
    """C05/C09: the later receipt is recoverable while the selected metadata stays older."""
    root = tmp_path / "owner"
    root.mkdir(mode=0o700)
    _, store, commands = setup(root)
    identity_at(root, store.installation)
    product = register(commands)
    commands.update_product_metadata("first", product, 0, ProductMetadataChanges(brand="Original"))
    archive, prepared = tmp_path / "archive", tmp_path / "prepared"
    snapshot = SQLiteSnapshots(store, archive, store.installation, Clock()).create("metadata")
    later = commands.update_product_metadata(
        "later", product, 1, ProductMetadataChanges(brand="Later")
    )
    SQLiteRestorations(store, archive, prepared, store.installation, Clock(), snapshot).prepare(
        "metadata"
    )
    assert (
        SQLiteActivation(root, store.installation, Clock(), prepared).activate().state == "active"
    )
    restored = open_storage(root, "edge")
    try:
        recovery = replace(commands, transactions=restored.database)
        original = recovery.original(
            CatalogAction.UPDATE_PRODUCT_METADATA, "later", commands.actor.current()
        )
        assert original.historical and original.operation_id == later.operation_id
        assert (
            recovery.update_product_metadata(
                "later", product, 1, ProductMetadataChanges(brand="Later")
            )
            == original
        )
        assert current(restored.database, product) == ProductMetadata("Original", "", 1)
    finally:
        restored.close()


def test_genuine_restoration_can_select_different_metadata_at_a_reused_revision(tmp_path):
    """C05/C09: divergent real generations explain why drafts must compare current values too."""
    root = tmp_path / "owner"
    root.mkdir(mode=0o700)
    _, store, commands = setup(root)
    identity_at(root, store.installation)
    product = register(commands)
    empty_archive, selected_archive = tmp_path / "empty-archive", tmp_path / "selected-archive"
    empty_prepared, selected_prepared = tmp_path / "empty-prepared", tmp_path / "selected-prepared"
    empty = SQLiteSnapshots(store, empty_archive, store.installation, Clock()).create("empty")
    commands.update_product_metadata(
        "restored-value", product, 0, ProductMetadataChanges(brand="Restored")
    )
    selected = SQLiteSnapshots(store, selected_archive, store.installation, Clock()).create(
        "selected"
    )
    SQLiteRestorations(
        store, empty_archive, empty_prepared, store.installation, Clock(), empty
    ).prepare("empty-branch")
    assert (
        SQLiteActivation(root, store.installation, Clock(), empty_prepared).activate().state
        == "active"
    )
    with closing(open_storage(root, "edge")) as branch:
        branch_commands = replace(commands, transactions=branch.database)
        branch_commands.update_product_metadata(
            "branch-value", product, 0, ProductMetadataChanges(brand="Baseline")
        )
        baseline = current(branch.database, product)
        later = branch_commands.update_product_metadata(
            "branch-later", product, 1, ProductMetadataChanges(brand="Submitted")
        )
        SQLiteRestorations(
            branch.database,
            selected_archive,
            selected_prepared,
            store.installation,
            Clock(),
            selected,
        ).prepare("selected-branch")
    assert (
        SQLiteActivation(root, store.installation, Clock(), selected_prepared).activate().state
        == "active"
    )
    with closing(open_storage(root, "edge")) as restored:
        recovery = replace(commands, transactions=restored.database)
        selected_value = current(restored.database, product)
        assert baseline == ProductMetadata("Baseline", "", 1)
        assert selected_value == ProductMetadata("Restored", "", baseline.revision)
        original = recovery.original(
            CatalogAction.UPDATE_PRODUCT_METADATA, "branch-later", commands.actor.current()
        )
        assert original.historical and original.operation_id == later.operation_id
        before = command_evidence(restored.database)
        assert (
            recovery.update_product_metadata(
                "branch-later", product, 1, ProductMetadataChanges(brand="Submitted")
            )
            == original
        )
        assert command_evidence(restored.database) == before
        assert current(restored.database, product) == selected_value


@pytest.mark.parametrize("version", [20, 30, 37, 38])
def test_genuine_previous_schema_migration_is_atomic_and_preserves_every_original_row(
    tmp_path, monkeypatch, version
):
    """C09: authentic old SQL and all original columns/rows survive schema39 upgrade."""
    names = {
        20: "v20-inventory-history-source",
        30: "v30-purchase-store-source",
        37: "v37-storage-location-source",
        38: "v38-storage-location-source",
    }
    source = Path(__file__).parents[1] / "fixtures/sqlite" / (names[version] + ".sql")
    path = tmp_path / "domus.sqlite3"
    with closing(sqlite3.connect(path, autocommit=True)) as db:
        db.executescript(source.read_text())
        assert db.execute("PRAGMA user_version").fetchone() == (version,)
        installation = Installation(
            *db.execute("SELECT instance_id,channel FROM installation").fetchone()
        )
        tables = [r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")]
        columns = {n: [r[1] for r in db.execute(f'PRAGMA table_info("{n}")')] for n in tables}
        rows = {n: db.execute(f'SELECT * FROM "{n}"').fetchall() for n in tables}
    path.chmod(0o600)
    store = SQLiteDatabase(path, installation)
    before = path.read_bytes()
    with monkeypatch.context() as patch:
        patch.setattr(
            storage, "PRODUCT_METADATA_STATEMENT", storage.PRODUCT_METADATA_STATEMENT + " BROKEN"
        )
        with pytest.raises(StorageFailure):
            store.initialize(require_existing=True)
    assert path.read_bytes() == before
    store.initialize(require_existing=True)
    with closing(sqlite3.connect(path)) as db:
        assert db.execute("PRAGMA user_version").fetchone() == (42,)
        for table in tables:
            selected = ",".join('"' + name + '"' for name in columns[table])
            assert sorted(
                db.execute(f'SELECT {selected} FROM "{table}"').fetchall(), key=repr
            ) == sorted(rows[table], key=repr)
        assert db.execute("SELECT COUNT(*) FROM inventory_product_metadata").fetchone() == (0,)
        assert db.execute("PRAGMA foreign_key_check").fetchall() == []
    SQLiteSnapshots(store, tmp_path / "archive", installation, Clock()).create("upgraded")


@pytest.mark.parametrize(
    "column,value",
    [
        ("brand", "\x00"),
        ("description", "\x80"),
        ("revision", 0),
        ("brand", "\u2028"),
        ("brand", "\u2029"),
    ],
)
def test_snapshot_and_current_read_reject_invalid_persisted_metadata(tmp_path, column, value):
    _, store, commands = setup(tmp_path)
    product = register(commands)
    commands.update_product_metadata("edit", product, 0, ProductMetadataChanges(brand="Valid"))
    with closing(sqlite3.connect(store.path, autocommit=True)) as db:
        db.execute("PRAGMA ignore_check_constraints=ON")
        db.execute(f'UPDATE inventory_product_metadata SET "{column}"=?', (value,))
    with pytest.raises(StorageFailure, match="invalid_product_metadata"):
        queries(commands).metadata(product)
    with pytest.raises(DatabaseRejected, match="invalid_snapshot_records"):
        SQLiteSnapshots(store, tmp_path / "bad", store.installation, Clock()).create("invalid")
