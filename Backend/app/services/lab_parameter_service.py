def calculate_status(parameter):
    if parameter.needs_review:
        return "needs_review"

    value = parameter.measured_value
    low = parameter.reference_min
    high = parameter.reference_max

    if value is None:
        return "unknown"

    if low is None and high is None:
        return "unknown"

    if low is not None and value < low:
        return "low"

    if high is not None and value > high:
        return "high"

    return "normal"