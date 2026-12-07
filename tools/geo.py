"""Local campus frame shared by every part of the project.

x is meters east and y is meters north of the centre of Snell Library.
The constants match data/README.md and the C++ and firmware code.
"""

ORIGIN_LAT = 42.3383406
ORIGIN_LON = -71.0879537
M_PER_DEG_LON = 82286   # meters per degree of longitude at Boston's latitude
M_PER_DEG_LAT = 111320  # meters per degree of latitude


def to_local(lat: float, lon: float) -> tuple[float, float]:
    """Latitude/longitude to (x, y) meters in the campus frame."""
    return ((lon - ORIGIN_LON) * M_PER_DEG_LON, (lat - ORIGIN_LAT) * M_PER_DEG_LAT)
