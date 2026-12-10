export class InvalidCorporateActionError extends Error {
  constructor(message = "Invalid corporate action.") {
    super(message);
    this.name = "InvalidCorporateActionError";
  }
}

export class CorporateActionNotFoundError extends Error {
  constructor() {
    super("Corporate action was not found.");
    this.name = "CorporateActionNotFoundError";
  }
}

export class CorporateActionAssetNotFoundError extends Error {
  constructor() {
    super("Asset was not found.");
    this.name = "CorporateActionAssetNotFoundError";
  }
}
