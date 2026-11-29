"""Both protected HTTP compositions retain strict metadata and legacy contracts."""

import json
import re
from dataclasses import replace

import pytest
from test_inventory_catalog_http import INVENTORY, OUTSIDER, VIEWER, get, post, register
from test_recurrence_http import USER
from test_rewards_http import member_context
from test_rewards_storage import command_evidence
from test_task_runtime import api as api

from domus.domain.identity import MAX_REVISION, Member, MemberStatus, Role


def details(api, product, *, user=USER, **params):
    return api.client.get(
        f"{INVENTORY}/products/{product}/metadata", headers=member_context(user), params=params
    )


def test_published_metadata_revision_schema_matches_the_exact_supported_range(api):
    """C08: generated schema admission agrees with canonical signed-64-bit revisions."""
    response = api.client.get("/api/v1/openapi.json")
    assert response.status_code == 200
    field = response.json()["components"]["schemas"]["ProductMetadataBody"]["properties"][
        "expected_revision"
    ]
    assert field["type"] == "string"
    for value in [0, 1, 9, 10, 2**53 - 1, 2**53, MAX_REVISION - 1, MAX_REVISION]:
        assert re.search(field["pattern"], str(value)), value
    for value in [
        "",
        "-1",
        "+1",
        "00",
        "01",
        "1.0",
        str(MAX_REVISION + 1),
        "9" * 19,
        "1" * 20,
        "0\n",
        "1\n",
    ]:
        assert re.search(field["pattern"], value) is None, value


def test_published_brand_schema_preserves_single_line_admission_and_multiline_description(api):
    """C01/C02/C08: JSON Schema patterns use search semantics, including trailing LF."""
    response = api.client.get("/api/v1/openapi.json")
    assert response.status_code == 200
    fields = response.json()["components"]["schemas"]["ProductMetadataChangesBody"]["properties"]
    assert fields["brand"]["maxLength"] == 160 and fields["description"]["maxLength"] == 1000
    for value in ["", "Brand", "🧼" * 160, "\ufeffBrand"]:
        assert re.search(fields["brand"]["pattern"], value)
    for value in ["\u2028", "\u2029", "Brand\n", "Brand\r", "\ud800", "\x85"]:
        assert re.search(fields["brand"]["pattern"], value) is None, repr(value)
    for value in ["\u2028", "\u2029", "One\r\nTwo\t😀"]:
        assert re.search(fields["description"]["pattern"], value)


def test_metadata_patch_schema_keeps_omitted_fields_optional_without_defaults(api):
    """C08: schema-driven clients must not materialize an unintended explicit clear."""
    response = api.client.get("/api/v1/openapi.json")
    assert response.status_code == 200
    schema = response.json()["components"]["schemas"]["ProductMetadataChangesBody"]
    assert schema["minProperties"] == 1 and schema["additionalProperties"] is False
    for name in ("brand", "description"):
        assert name not in schema.get("required", [])
        assert schema["properties"][name]["type"] == "string"
        assert "default" not in schema["properties"][name]


def test_metadata_product_id_schemas_reject_trailing_line_terminators_like_the_runtime(api):
    """C08: both new identifier schemas preserve the runtime's exact identifier boundary."""
    api.user(USER, True)
    response = api.client.get("/api/v1/openapi.json")
    assert response.status_code == 200
    schema = response.json()
    body = schema["components"]["schemas"]["ProductMetadataBody"]["properties"]["product_id"]
    parameters = schema["paths"][INVENTORY + "/products/{product_id}/metadata"]["get"]["parameters"]
    path = next(parameter["schema"] for parameter in parameters if parameter["in"] == "path")
    for field in (body, path):
        for value in ("P", "P_.:-9", "P" * 128):
            assert re.search(field["pattern"], value), value
        for value in ("", ".", "P" * 129, "P ", "P\n", "P\r", "P\r\n", "P\u2028", "P\u2029"):
            assert re.search(field["pattern"], value) is None, repr(value)
    before = command_evidence(api.store)
    for index, value in enumerate(("P\n", "P\r", "P\r\n", "P\u2028", "P\u2029")):
        rejected = post(
            api,
            f"invalid-identifier-{index}",
            "update-product-metadata",
            product_id=value,
            expected_revision="0",
            changes={"brand": "Brand"},
        )
        assert rejected.status_code == 422
    assert command_evidence(api.store) == before


def test_changed_fields_preserve_literal_details_and_every_legacy_catalog_shape(api):
    """C01/C02/C03/C05/C08: lazy details never widen strict register/catalog contracts."""
    api.user(USER, True)
    product = register(api, "soap", "Soap", "piece")
    legacy = get(api).json()
    counts = command_evidence(api.store)
    assert details(api, product).json() == {
        "product_id": product,
        "product_name": "Soap",
        "may_manage": True,
        "brand": "",
        "description": "",
        "revision": "0",
    }
    assert command_evidence(api.store) == counts
    assert details(api, "foreign-product").status_code == 404
    assert details(api, product, household_id="other").status_code == 422
    brand, description = "🧼" * 160, "One\r\nTwo\t" + "🧼" * 991
    assert len(description) == 1000
    changed = post(
        api,
        "first",
        "update-product-metadata",
        product_id=product,
        expected_revision="0",
        changes={"brand": brand, "description": description},
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["result"] == {
        "product_id": product,
        "brand": brand,
        "description": description,
        "revision": "1",
    }
    assert get(api).json() == legacy
    next_result = post(
        api,
        "brand-only",
        "update-product-metadata",
        product_id=product,
        expected_revision="1",
        changes={"brand": "New brand"},
    )
    assert next_result.status_code == 200, next_result.text
    assert next_result.json()["result"]["description"] == description
    assert details(api, product).json() == {
        "product_id": product,
        "product_name": "Soap",
        "may_manage": True,
        "brand": "New brand",
        "description": description,
        "revision": "2",
    }
    original = f"{INVENTORY}/requests/inventory.update-product-metadata/first"
    assert api.client.get(original, headers=member_context(USER)).json() == changed.json()
    assert (
        post(
            api,
            "first",
            "update-product-metadata",
            product_id=product,
            expected_revision="0",
            changes={"brand": brand, "description": description},
        ).json()
        == changed.json()
    )
    counts = command_evidence(api.store)
    for key, revision, changes, code in (
        ("unchanged", "2", {"brand": "New brand"}, "inventory_product_metadata_unchanged"),
        ("stale", "1", {"description": "New"}, "revision_conflict"),
        (
            "brand-only",
            "1",
            {"brand": "New brand", "description": description},
            "idempotency_conflict",
        ),
    ):
        result = post(
            api,
            key,
            "update-product-metadata",
            product_id=product,
            expected_revision=revision,
            changes=changes,
        )
        assert result.status_code == 409 and result.json()["code"] == code
    assert command_evidence(api.store) == counts
    cleared = post(
        api,
        "clear",
        "update-product-metadata",
        product_id=product,
        expected_revision="2",
        changes={"brand": "", "description": ""},
    )
    assert cleared.status_code == 200 and cleared.json()["result"]["revision"] == "3"
    assert (
        details(api, product).json()["brand"] == details(api, product).json()["description"] == ""
    )


@pytest.mark.parametrize(
    "changes",
    [
        {},
        None,
        [],
        {"brand": None},
        {"description": None},
        {"brand": True},
        {"brand": "x" * 161},
        {"description": "x" * 1001},
        {"brand": "\n"},
        {"brand": "One\u2028Two"},
        {"brand": "One\u2029Two"},
        {"description": "\x00"},
        {"description": "\x80"},
        {"brand": "\ud800"},
        {"description": "\udfff"},
        {"brand": "Valid", "unexpected": "private"},
    ],
)
def test_invalid_changes_are_rejected_before_any_metadata_or_command_effect(api, changes):
    api.user(USER, True)
    product = register(api, "soap", "Soap", "piece")
    counts = command_evidence(api.store)
    response = api.client.post(
        INVENTORY + "/commands",
        content=json.dumps(
            {
                "action": "inventory.update-product-metadata",
                "product_id": product,
                "expected_revision": "0",
                "changes": changes,
            }
        ).encode(),
        headers=api.headers("invalid")
        | member_context(USER)
        | {"Content-Type": "application/json"},
    )
    assert response.status_code == 422, response.text
    assert command_evidence(api.store) == counts
    assert details(api, product).json()["revision"] == "0"


@pytest.mark.parametrize("revision", [0, True, None, "-1", "00", "1.0", "9223372036854775808"])
def test_wire_revision_is_canonical_and_bounded_without_widening_old_revisions(api, revision):
    api.user(USER, True)
    product = register(api, "soap", "Soap", "piece")
    counts = command_evidence(api.store)
    response = post(
        api,
        "invalid",
        "update-product-metadata",
        product_id=product,
        expected_revision=revision,
        changes={"brand": "Brand"},
    )
    assert response.status_code == 422, response.text
    assert command_evidence(api.store) == counts


def test_current_read_write_and_original_authority_remain_distinct(api):
    """C07: read-only membership sees metadata, while writes/recovery need current management."""
    with api.store.write() as unit:
        unit.members.save(Member("viewer", "home", VIEWER, Role.VIEWER, MemberStatus.ACTIVE, 1), 0)
    api.user(USER, True)
    product = register(api, "soap", "Soap", "piece")
    original = post(
        api,
        "save",
        "update-product-metadata",
        product_id=product,
        expected_revision="0",
        changes={"brand": "Brand"},
    )
    assert original.status_code == 200
    original_url = f"{INVENTORY}/requests/inventory.update-product-metadata/save"
    api.user(VIEWER)
    view = details(api, product, user=VIEWER)
    assert view.status_code == 200 and view.json()["may_manage"] is False
    assert view.json()["brand"] == "Brand"
    counts = command_evidence(api.store)
    assert (
        post(
            api,
            "forged",
            "update-product-metadata",
            user=VIEWER,
            product_id=product,
            expected_revision="1",
            changes={"brand": "Viewer"},
        ).status_code
        == 403
    )
    assert api.client.get(original_url, headers=member_context(VIEWER)).status_code == 403
    assert command_evidence(api.store) == counts
    api.user(OUTSIDER)
    assert details(api, product, user=OUTSIDER).status_code == 403
    api.user(USER, True)
    with api.store.write() as unit:
        member = unit.members.by_user("home", USER)
        unit.members.save(
            replace(member, status=MemberStatus.SUSPENDED, revision=member.revision + 1),
            member.revision,
        )
    assert details(api, product).status_code == 403
    assert api.client.get(original_url, headers=member_context(USER)).status_code == 403
    assert (
        post(
            api,
            "save",
            "update-product-metadata",
            product_id=product,
            expected_revision="0",
            changes={"brand": "Brand"},
        ).status_code
        == 403
    )
    assert command_evidence(api.store) == counts
