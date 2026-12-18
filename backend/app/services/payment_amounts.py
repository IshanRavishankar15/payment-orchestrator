from decimal import Decimal, InvalidOperation


CURRENCY_PRECISION = {
    "USD": 2,
    "EUR": 2,
    "GBP": 2,
    "INR": 2,
    "JPY": 0,
    "KWD": 3,
}


class UnsupportedCurrency(Exception):
    pass


class InvalidMajorAmount(Exception):
    pass


def currency_precision(currency: str) -> int:
    try:
        return CURRENCY_PRECISION[currency]
    except KeyError as error:
        raise UnsupportedCurrency(currency) from error


def major_amount_to_minor(value: Decimal, currency: str) -> int:
    precision = currency_precision(currency)
    if not value.is_finite() or value <= 0:
        raise InvalidMajorAmount("Amount must be a positive finite value.")

    try:
        scaled = value.scaleb(precision)
        if scaled != scaled.to_integral_value():
            raise InvalidMajorAmount(
                f"{currency} supports at most {precision} decimal places."
            )
        minor = int(scaled)
    except (InvalidOperation, OverflowError, ValueError) as error:
        raise InvalidMajorAmount("Amount could not be converted safely.") from error

    if minor <= 0 or minor > 2_147_483_647:
        raise InvalidMajorAmount("Amount is outside the supported minor-unit range.")
    return minor
