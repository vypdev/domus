"""Stable household shopping list identities and literal names."""

from dataclasses import dataclass, replace
from unicodedata import category, normalize

from domus.domain.errors import Conflict, InvalidInput
from domus.domain.identity import validate_revision
from domus.domain.storage import Installation, JsonDocument, validate_identifier
from domus.domain.task_values import validate_task_time

MAX_LIST_LABEL = 160
DEFAULT_LIST_LABEL = "General"


def shopping_list_label_key(label: str) -> str:
    if (
        not isinstance(label, str)
        or not 1 <= len(label) <= MAX_LIST_LABEL
        or any(category(character) in ("Cc", "Cs", "Zl", "Zp") for character in label)
    ):
        raise InvalidInput("invalid_shopping_list_label")
    key = normalize("NFC", normalize("NFC", label.strip()).casefold())
    if not key:
        raise InvalidInput("invalid_shopping_list_label")
    return key


def default_shopping_list_id(installation: Installation, household_id: str) -> str:
    validate_identifier(household_id)
    return JsonDocument.from_value(
        {
            "kind": "shopping.default-list.v1",
            "installation": installation.instance_id,
            "channel": installation.channel,
            "household": household_id,
        }
    ).fingerprint


@dataclass(frozen=True, slots=True)
class NamedShoppingList:
    list_id: str
    label: str
    revision: int
    created_at: int
    is_default: bool = False

    def __post_init__(self) -> None:
        validate_identifier(self.list_id)
        shopping_list_label_key(self.label)
        validate_revision(self.revision)
        validate_task_time(self.created_at)
        if type(self.is_default) is not bool:
            raise InvalidInput("invalid_shopping_list_role")

    @classmethod
    def default(cls, installation: Installation, household_id: str) -> NamedShoppingList:
        return cls(
            default_shopping_list_id(installation, household_id), DEFAULT_LIST_LABEL, 1, 0, True
        )

    def rename(self, label: str, expected_revision: int, expected_label: str) -> NamedShoppingList:
        validate_revision(expected_revision)
        shopping_list_label_key(expected_label)
        shopping_list_label_key(label)
        if self.revision != expected_revision or self.label != expected_label:
            raise Conflict("shopping_list_revision_conflict")
        if self.label == label:
            raise Conflict("shopping_list_unchanged")
        return replace(self, label=label, revision=self.revision + 1)
