export class AppError extends Error {}

export class BillingReadOnlyError extends AppError {
  constructor(message: string) {
    super(message);
    this.name = "BillingReadOnlyError";
  }
}

export class DuplicateOperationError extends Error {
  constructor() {
    super("Операция уже записана / Operatsiya allaqachon yozilgan");
    this.name = "DuplicateOperationError";
  }
}
