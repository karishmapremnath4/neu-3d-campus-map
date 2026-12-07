"""Join the drawn lines of a route's pathways into one line, in travel order."""


def join_route(result, pathways: list, paths: list) -> dict:
    """result has .buildings and .pathways (row indices); pathways[i].from_ is
    the building a row's stored line starts at; paths[i] is that line.

    Returns {"polyline": [[x, y], ...], "segments": [{"points", "straight", "tunnel",
    "stairs", "from", "to", "distance"}]}; from/to are the building ids each
    segment joins in travel order, stairs comes from the dataset's has_stairs.
    A row travelled against its stored direction is reversed. Joints between
    segments appear once in the polyline.
    """
    segments, polyline = [], []
    for k, row in enumerate(result.pathways):
        drawn = paths[row]
        points = [list(p) for p in drawn["points"]]
        if pathways[row].from_ != result.buildings[k]:
            points.reverse()
        segments.append({"points": points, "straight": drawn["straight"], "tunnel": drawn["tunnel"],
                         "stairs": bool(pathways[row].has_stairs),
                         "from": result.buildings[k], "to": result.buildings[k + 1],
                         "distance": pathways[row].distance})
        polyline.extend(points if not polyline else points[1:])
    return {"polyline": polyline, "segments": segments}
