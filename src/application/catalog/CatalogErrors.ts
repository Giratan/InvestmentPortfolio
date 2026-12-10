export class DuplicateCatalogEntryError extends Error {
  constructor() {
    super("A catalog entry with the same unique key already exists.");
    this.name = "DuplicateCatalogEntryError";
  }
}

export class CatalogReferenceNotFoundError extends Error {
  constructor() {
    super("A referenced catalog entry was not found.");
    this.name = "CatalogReferenceNotFoundError";
  }
}

export class CatalogCursorNotFoundError extends Error {
  constructor() {
    super("The asset pagination cursor was not found.");
    this.name = "CatalogCursorNotFoundError";
  }
}
