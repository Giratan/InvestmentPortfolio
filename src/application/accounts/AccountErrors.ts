export class AccountNotFoundError extends Error {
  constructor() {
    super("Account was not found.");
    this.name = "AccountNotFoundError";
  }
}

export class AccountAlreadyExistsError extends Error {
  constructor() {
    super("The user already has an account.");
    this.name = "AccountAlreadyExistsError";
  }
}

export class InvalidAccountRequestError extends Error {
  constructor(message = "Invalid account request.") {
    super(message);
    this.name = "InvalidAccountRequestError";
  }
}

export class InvalidCardPanError extends Error {
  constructor() {
    super("The card number is invalid.");
    this.name = "InvalidCardPanError";
  }
}

export class PaymentCardLimitError extends Error {
  constructor() {
    super("The maximum number of payment cards has been reached.");
    this.name = "PaymentCardLimitError";
  }
}

export class DuplicatePaymentCardError extends Error {
  constructor() {
    super("A payment card with this number is already registered.");
    this.name = "DuplicatePaymentCardError";
  }
}

export class CardNotFoundError extends Error {
  constructor() {
    super("Payment card was not found.");
    this.name = "CardNotFoundError";
  }
}

export class CardBlockedError extends Error {
  constructor() {
    super("The payment card is blocked.");
    this.name = "CardBlockedError";
  }
}

export class LivePaymentsUnsupportedError extends Error {
  constructor() {
    super("Live (non-test) payment processing is not supported.");
    this.name = "LivePaymentsUnsupportedError";
  }
}

export class CardDeclinedError extends Error {
  constructor(readonly declineCode: "CARD_DECLINED" | "INSUFFICIENT_FUNDS") {
    super("The payment card was declined.");
    this.name = "CardDeclinedError";
  }
}

export class InsufficientAccountFundsError extends Error {
  constructor() {
    super("Insufficient account funds.");
    this.name = "InsufficientAccountFundsError";
  }
}

export class PortfolioNotFoundError extends Error {
  constructor() {
    super("Portfolio was not found.");
    this.name = "PortfolioNotFoundError";
  }
}

export class InsufficientInvestedFundsError extends Error {
  constructor() {
    super("Insufficient invested funds in the portfolio.");
    this.name = "InsufficientInvestedFundsError";
  }
}

export class MissingExchangeRateError extends Error {
  constructor() {
    super("No exchange rate is available for this currency pair.");
    this.name = "MissingExchangeRateError";
  }
}
