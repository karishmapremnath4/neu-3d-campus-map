from tools.geo import to_local


def test_origin_maps_to_zero():
    assert to_local(42.3383406, -71.0879537) == (0.0, 0.0)


def test_snell_entrance_matches_dataset():
    # buildings.csv row 0: 42.3384933,-71.0881603 -> (-17, 17)
    x, y = to_local(42.3384933, -71.0881603)
    assert round(x) == -17 and round(y) == 17


def test_east_and_north_are_positive():
    x, y = to_local(42.3393406, -71.0869537)
    assert x > 0 and y > 0
