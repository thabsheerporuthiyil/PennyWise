from app.database.models import User


def test_custom_auth_user_fields_and_defaults() -> None:
    user = User(email="ada@example.com", display_name="Ada", password_hash="argon-hash")

    assert user.email == "ada@example.com"
    assert user.password_hash == "argon-hash"
    assert user.auth_subject is None
    assert User.default_currency.default.arg == "INR"
    assert User.timezone.default.arg == "Asia/Kolkata"
    assert User.is_active.default.arg is True
