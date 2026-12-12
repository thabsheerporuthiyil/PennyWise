"""Expected finance API errors, separated from persistence details."""


class FinanceError(Exception):
    def __init__(self, status_code: int, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


class FinanceNotFound(FinanceError):
    def __init__(self, resource: str) -> None:
        super().__init__(404, f"{resource} was not found.")


class FinanceConflict(FinanceError):
    def __init__(self, detail: str) -> None:
        super().__init__(409, detail)


class FinanceValidationError(FinanceError):
    def __init__(self, detail: str) -> None:
        super().__init__(422, detail)
