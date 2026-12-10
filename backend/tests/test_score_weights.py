"""Before the interview the candidate can split the 100 points between behaviour and answers (10 to 90)."""

from app.services.rubric import score_criteria, split_for

RAW = {"face_presence": 100, "eye_contact": 100, "engagement": 100, "concept": 0, "accuracy": 0, "clarity": 0}


def _halves(criteria):
    b = sum(c["points"] for c in criteria if c["group"] == "behaviour")
    a = sum(c["weight"] for c in criteria if c["group"] == "answer")
    return round(b, 1), round(a, 1)


def test_default_split_is_half_and_half():
    assert split_for(None) == (50, 50)
    assert _halves(score_criteria(RAW)) == (50.0, 50.0)


def test_behaviour_weight_moves_points_between_halves():
    assert _halves(score_criteria(RAW, 70)) == (70.0, 30.0)


def test_behaviour_weight_is_kept_within_limits():
    assert split_for(5) == (10, 90)
    assert split_for(95) == (90, 10)


def test_behaviour_weight_can_go_below_half():
    assert _halves(score_criteria(RAW, 30)) == (30.0, 70.0)
