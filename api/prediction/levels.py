"""
Risk score to level conversion utilities.
0-30 low, 31-55 moderate, 56-80 high, 81-100 critical.
"""

from . import config


def clamp_score(score: float) -> int:
    return max(0, min(100, int(round(score))))


def score_to_level(score: int) -> str:
    s = clamp_score(score)
    if s <= config.LEVEL_LOW_MAX:
        return "low"
    if s <= config.LEVEL_MODERATE_MAX:
        return "moderate"
    if s <= config.LEVEL_HIGH_MAX:
        return "high"
    return "critical"


def is_level_higher(new_level: str, previous_level: str | None) -> bool:
    if previous_level is None:
        return True
    return config.LEVEL_ORDER.get(new_level, 0) > config.LEVEL_ORDER.get(previous_level, 0)
