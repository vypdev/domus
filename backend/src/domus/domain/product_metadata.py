"""Literal optional product facts have a revision separate from stock and demand."""

from dataclasses import dataclass

from domus.domain.errors import Conflict, InvalidInput
from domus.domain.identity import MAX_REVISION
from domus.domain.task_values import validate_task_text

MAX_PRODUCT_BRAND = 160
MAX_PRODUCT_DESCRIPTION = 1000


def _text(value: object, maximum: int, code: str, *, multiline: bool) -> str:
    if not isinstance(value, str) or any("\x80" <= char <= "\x9f" for char in value):
        raise InvalidInput(code)
    try:
        validate_task_text(value, maximum, required=False, multiline=multiline)
    except InvalidInput:
        raise InvalidInput(code) from None
    return value


def product_brand(value: object) -> str:
    text = _text(value, MAX_PRODUCT_BRAND, "invalid_product_brand", multiline=False)
    if "\u2028" in text or "\u2029" in text:
        raise InvalidInput("invalid_product_brand")
    return text


def product_description(value: object) -> str:
    return _text(value, MAX_PRODUCT_DESCRIPTION, "invalid_product_description", multiline=True)


def validate_metadata_revision(value: object) -> None:
    if type(value) is not int or not 0 <= value <= MAX_REVISION:
        raise InvalidInput("invalid_product_metadata_revision")


@dataclass(frozen=True, slots=True)
class ProductMetadataChanges:
    """None means omitted; an admitted empty string is an explicit clear."""

    brand: str | None = None
    description: str | None = None

    def __post_init__(self) -> None:
        if self.brand is None and self.description is None:
            raise InvalidInput("invalid_product_metadata_changes")
        if self.brand is not None:
            product_brand(self.brand)
        if self.description is not None:
            product_description(self.description)


@dataclass(frozen=True, slots=True)
class ProductMetadata:
    brand: str = ""
    description: str = ""
    revision: int = 0

    def __post_init__(self) -> None:
        product_brand(self.brand)
        product_description(self.description)
        validate_metadata_revision(self.revision)
        if self.revision == 0 and (self.brand or self.description):
            raise InvalidInput("invalid_product_metadata_revision")

    def change(self, changes: ProductMetadataChanges) -> ProductMetadata:
        brand = self.brand if changes.brand is None else changes.brand
        description = self.description if changes.description is None else changes.description
        if (brand, description) == (self.brand, self.description):
            raise Conflict("inventory_product_metadata_unchanged")
        if self.revision == MAX_REVISION:
            raise Conflict("inventory_product_metadata_revision_exhausted")
        return ProductMetadata(brand, description, self.revision + 1)
