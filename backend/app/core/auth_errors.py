"""Expected authentication failures mapped to safe HTTP responses."""


class AuthError(Exception):
    status_code = 400
    public_message = "The authentication request could not be completed."

    def __init__(self, message: str | None = None) -> None:
        super().__init__(message or self.public_message)


class InvalidCredentials(AuthError):
    status_code = 401
    public_message = "Invalid email or password."


class EmailVerificationRequired(AuthError):
    status_code = 403
    public_message = "Verify your email address before signing in."


class InvalidActionToken(AuthError):
    status_code = 400
    public_message = "This link is invalid or has expired. Request a new one."


class VerificationCodeRejected(AuthError):
    status_code = 400
    code = "verification_code_rejected"
    public_message = "That code is invalid or expired. Request a new code and try again."


class PasswordReuseRejected(AuthError):
    status_code = 400
    public_message = "Choose a password different from your current password."


class RefreshTokenRejected(AuthError):
    status_code = 401
    public_message = "Your session has expired. Sign in again."


class EmailDeliveryUnavailable(AuthError):
    status_code = 503
    public_message = "Email delivery is not configured. Contact support."


class AuthRateLimitExceeded(AuthError):
    status_code = 429
    public_message = "Too many attempts. Please try again later."

    def __init__(self, retry_after: int) -> None:
        super().__init__()
        self.retry_after = max(1, retry_after)


class AuthConfigurationError(AuthError):
    status_code = 503
    public_message = "Authentication is temporarily unavailable."
