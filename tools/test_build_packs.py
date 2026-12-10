import json

import chess

import build_packs as bp

# FEN antes do lance do adversário; depois dele as brancas dão garfo com o cavalo.
FEN = "r3k3/pp6/8/3N4/8/8/PP6/4K3 b q - 0 1"
MOVES = "a7a6 d5c7 e8d7 c7a8"


def row(**kw):
    base = {
        "PuzzleId": "abc", "FEN": FEN, "Moves": MOVES, "Rating": "1000", "RatingDeviation": "75",
        "Popularity": "95", "NbPlays": "5000", "Themes": "fork short crushing",
    }
    return base | kw


def test_perfil_b_exige_pureza_curto_e_sem_mate():
    ok = {"fork", "short"}
    assert bp.b_level("fork", ok, 5000, 95, 75) == 0
    assert bp.b_level("fork", ok | {"mate"}, 5000, 95, 75) is None
    assert bp.b_level("fork", {"fork", "long"}, 5000, 95, 75) == 3
    assert bp.b_level("fork", ok | {"pin", "skewer"}, 5000, 95, 75) == 4
    assert bp.b_level("fork", ok, 500, 95, 75) == 1
    assert bp.b_level("fork", ok, 5000, 95, 95) is None


def test_variante_do_lance_chave():
    out = bp.to_row("fork", ("abc", FEN, MOVES, 1000, 5000, "fork short"), "BG", "")
    assert out[8] == ["N", "q", ""]
    assert out[5] == 2


def test_xeque_duplo_tem_precedencia():
    s = bp.Sampler("x")
    s.add(row(Themes="doubleCheck discoveredCheck short"))
    chosen = s.selection(bp.DOUBLE, 0)
    assert [c[2] for c in chosen.values()] == ["dbl"]


def test_build_grava_pacotes_e_manifesto(tmp_path):
    rows = [row(PuzzleId=f"p{i}") for i in range(400)]
    manifest, problems = bp.build(rows, "2026-12-01", tmp_path, strict=False)
    fork = manifest["themes"]["fork"]
    assert fork["counts"]["B"][3] == 300  # meta por degrau
    assert fork["minB"] == 1000
    data = json.loads((tmp_path / "fork.json").read_text())
    assert data["fields"] == bp.FIELDS
    assert len(data["rows"]) >= 300
    assert any(p.startswith("pin:") for p in problems)
    assert chess.Board(data["rows"][0][1]).is_valid()
