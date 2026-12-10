#!/usr/bin/env python3
"""Gera os pacotes de puzzles do AIChess a partir da base CC0 do Lichess (§4.3)."""

from __future__ import annotations

import argparse
import csv
import io
import json
import random
import sys
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

import chess
import zstandard

MIN_RATING, STEP, BUCKETS = 400, 200, 12

MECHANISM = frozenset(
    "fork pin skewer discoveredAttack discoveredCheck doubleCheck capturingDefender deflection "
    "attraction interference intermezzo clearance xRayAttack quietMove defensiveMove zugzwang "
    "trappedPiece hangingPiece collinearMove promotion underPromotion".split()
)

DOUBLE = "discoveredCheck+doubleCheck"
THEMES = [
    "hangingPiece", "mateIn1", "fork", "pin", "skewer", "capturingDefender", "discoveredAttack",
    "backRankMate", "mateIn2", DOUBLE, "xRayAttack", "trappedPiece", "attraction", "deflection",
    "interference", "clearance", "intermezzo", "quietMove", "defensiveMove", "zugzwang",
]
MATE_THEMES = {"mateIn1", "mateIn2", "backRankMate"}
RARE = {"capturingDefender", "interference", "xRayAttack", DOUBLE}
MIX = "mix"

MATE_PATTERNS = {
    "backRankMate": "backRank", "smotheredMate": "smothered", "anastasiaMate": "anastasia",
    "arabianMate": "arabian", "hookMate": "hook",
}

# Afrouxamento do perfil (§2.5), cumulativo: (NbPlays B, NbPlays G, Popularity B, aceita long, sem pureza)
LEVELS = [
    {"plays": 1000, "pop": 80, "long": False, "impure": False},
    {"plays": 100, "pop": 80, "long": False, "impure": False},
    {"plays": 100, "pop": 50, "long": False, "impure": False},
    {"plays": 100, "pop": 50, "long": True, "impure": False},
    {"plays": 100, "pop": 50, "long": True, "impure": True},
]
ACCEPT_BUCKETS = range(0, 8)  # degraus de 400 a 2000
MIN_B_BUCKET = 60


def targets(theme: str) -> tuple[int, int]:
    """Metas por degrau (perfil B, perfil G)."""
    if theme == MIX:
        return 0, 800
    if theme == "defensiveMove":
        return 900, 100
    return 300, 100


def bucket_of(rating: int) -> int | None:
    b = (rating - MIN_RATING) // STEP
    return b if 0 <= b < BUCKETS else None


def target_tags(theme: str) -> set[str]:
    return set(theme.split("+"))


def passes_g(plays: int, pop: int, rd: int) -> bool:
    return pop >= 70 and plays >= 300 and rd <= 100


def b_level(theme: str, tags: set[str], plays: int, pop: int, rd: int) -> int | None:
    """Menor nível de afrouxamento em que o puzzle entra no perfil B."""
    if rd > 90:
        return None
    if "mate" in tags and theme != DOUBLE and theme not in MATE_THEMES:
        return None
    others = len((tags & MECHANISM) - target_tags(theme))
    short = "oneMove" in tags or "short" in tags
    for level, rule in enumerate(LEVELS):
        if (
            plays >= rule["plays"]
            and pop >= rule["pop"]
            and (short or (rule["long"] and "long" in tags))
            and (others <= 1 or rule["impure"])
        ):
            return level
    return None


class Reservoir:
    """Amostragem uniforme de tamanho fixo (algoritmo R)."""

    __slots__ = ("size", "seen", "items")

    def __init__(self, size: int):
        self.size, self.seen, self.items = size, 0, []

    def add(self, item, rng: random.Random) -> None:
        self.seen += 1
        if len(self.items) < self.size:
            self.items.append(item)
        else:
            j = rng.randrange(self.seen)
            if j < self.size:
                self.items[j] = item


class Sampler:
    def __init__(self, seed: str):
        self.rng = random.Random(seed)
        # (tema, subtipo, degrau, nível) -> Reservoir; nível "G" = perfil geral
        self.res: dict[tuple, Reservoir] = {}

    def _add(self, key: tuple, size: int, record) -> None:
        r = self.res.get(key)
        if r is None:
            r = self.res[key] = Reservoir(size)
        r.add(record, self.rng)

    def add(self, row: dict) -> None:
        rating = int(row["Rating"])
        bucket = bucket_of(rating)
        if bucket is None:
            return
        tags = set(row["Themes"].split())
        plays, pop, rd = int(row["NbPlays"]), int(row["Popularity"]), int(row["RatingDeviation"])
        in_g = passes_g(plays, pop, rd)
        record = (row["PuzzleId"], row["FEN"], row["Moves"], rating, plays, row["Themes"])

        if in_g:
            self._add((MIX, "", bucket, "G"), targets(MIX)[1], record)

        for theme in THEMES:
            wanted = target_tags(theme)
            if not tags & wanted:
                continue
            sub = ""
            size_b, size_g = targets(theme)
            if theme == DOUBLE:  # xeque duplo tem precedência (§2.2)
                sub = "dbl" if "doubleCheck" in tags else "disc"
                size_b, size_g = size_b // 2, size_g // 2
            level = b_level(theme, tags, plays, pop, rd)
            if level is not None and (level == 0 or theme in RARE):
                self._add((theme, sub, bucket, level), size_b, record)
            if in_g:
                self._add((theme, sub, bucket, "G"), size_g, record)

    def level_counts(self, theme: str, level: int) -> list[int]:
        """Quantos puzzles B existem por degrau, limitados à meta, até o nível dado."""
        subs = ["dbl", "disc"] if theme == DOUBLE else [""]
        size_b = targets(theme)[0] // len(subs)
        out = []
        for b in range(BUCKETS):
            total = 0
            for sub in subs:
                n = sum(
                    len(self.res[k].items)
                    for lv in range(level + 1)
                    if (k := (theme, sub, b, lv)) in self.res
                )
                total += min(n, size_b)
            out.append(total)
        return out

    def relax_level(self, theme: str) -> int:
        if theme not in RARE:
            return 0
        for level in range(len(LEVELS)):
            if all(self.level_counts(theme, level)[b] >= 80 for b in ACCEPT_BUCKETS):
                return level
        return len(LEVELS) - 1

    def selection(self, theme: str, level: int) -> dict[str, tuple[tuple, str, str]]:
        """id -> (registro, perfil, subtipo). Todo puzzle B também passa em G."""
        subs = ["dbl", "disc"] if theme == DOUBLE else [""]
        size_b = targets(theme)[0] // len(subs)
        chosen: dict[str, tuple[tuple, str, str]] = {}
        for sub in subs:
            for b in range(BUCKETS):
                left = size_b
                for lv in range(level + 1):
                    r = self.res.get((theme, sub, b, lv))
                    if not r:
                        continue
                    for rec in r.items[:left]:
                        # afrouxados podem não passar nos limiares de G
                        chosen[rec[0]] = (rec, "BG" if lv == 0 else "B", sub)
                    left -= min(left, len(r.items))
                g = self.res.get((theme, sub, b, "G"))
                for rec in g.items if g else []:
                    chosen.setdefault(rec[0], (rec, "G", sub))
        return chosen


def variant(theme: str, board: chess.Board, key: chess.Move, tags: set[str], sub: str) -> list[str]:
    """v = [peça, setor, subtipo] do lance-chave (§3.7)."""
    piece = board.piece_at(key.from_square).symbol().upper()
    file = chess.square_file(key.to_square)
    sector = "q" if file <= 2 else "c" if file <= 4 else "k"
    subtype = sub
    if theme == "pin":
        enemy = not board.turn
        pinned = lambda b: {s for s in chess.SquareSet(b.occupied_co[enemy]) if b.is_pinned(enemy, s)}
        after = board.copy(stack=False)
        after.push(key)
        subtype = "abs" if pinned(after) - pinned(board) else "rel"
    elif theme == "discoveredAttack":
        subtype = "chk" if board.gives_check(key) else ""
    elif theme in MATE_THEMES:
        subtype = next((name for tag, name in MATE_PATTERNS.items() if tag in tags), "other")
    return [piece, sector, subtype]


def to_row(theme: str, record: tuple, prof: str, sub: str) -> list | None:
    pid, fen, moves, rating, plays, themes = record
    ucis = moves.split()
    if len(ucis) < 2:
        return None
    board = chess.Board(fen)
    try:
        board.push_uci(ucis[0])  # 1º lance é do adversário
        key = board.parse_uci(ucis[1])
    except ValueError:
        return None
    tags = set(themes.split())
    v = variant(theme, board, key, tags, sub)
    return [pid, fen, moves, rating, plays, len(ucis) // 2, prof, sorted(tags & MECHANISM), v]


FIELDS = ["id", "fen", "moves", "rating", "plays", "len", "prof", "tags", "v"]


def build(rows, version: str, out: Path, strict: bool = True) -> tuple[dict, list[str]]:
    sampler = Sampler(version)
    for i, row in enumerate(rows):
        sampler.add(row)
        if i and i % 500_000 == 0:
            print(f"  {i:,} linhas", file=sys.stderr)

    out.mkdir(parents=True, exist_ok=True)
    manifest = {
        "version": version,
        "dbDate": version,
        "seed": version,
        "generatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "themes": {},
    }
    problems: list[str] = []
    for theme in [*THEMES, MIX]:
        level = sampler.relax_level(theme) if theme != MIX else 0
        if theme == MIX:
            chosen = {
                rec[0]: (rec, "G", "")
                for b in range(BUCKETS)
                if (r := sampler.res.get((MIX, "", b, "G")))
                for rec in r.items
            }
        else:
            chosen = sampler.selection(theme, level)
        packed = [r for r in (to_row(theme, *c) for c in chosen.values()) if r]
        packed.sort(key=lambda r: (r[3], r[0]))

        counts = {p: [0] * BUCKETS for p in "BG"}
        for r in packed:
            for p in r[6]:
                counts[p][bucket_of(r[3])] += 1

        name = f"{theme}.json"
        text = json.dumps(
            {"theme": theme, "version": version, "fields": FIELDS, "rows": packed},
            separators=(",", ":"),
        )
        (out / name).write_text(text, encoding="utf-8")
        min_b = next(
            (MIN_RATING + STEP * i for i, n in enumerate(counts["B"]) if n >= MIN_B_BUCKET), MIN_RATING
        )
        entry = {"file": name, "bytes": len(text.encode()), "minB": min_b, "counts": counts}
        if level:
            entry["relaxed"] = {"level": level, **LEVELS[level]}
        manifest["themes"][theme] = entry

        if theme == MIX:
            continue
        total_b, total_g = sum(counts["B"]), sum(counts["G"])
        if total_b < 300 or total_g < 300:
            problems.append(f"{theme}: B={total_b} G={total_g} (mínimo 300)")
        floor = 80 if theme in RARE else 200
        low = [MIN_RATING + STEP * b for b in ACCEPT_BUCKETS if counts["B"][b] < floor]
        if low:
            print(f"ALERTA de recalibração: {theme} abaixo de {floor} B nos degraus {low}", file=sys.stderr)

    (out / "manifest.json").write_text(json.dumps(manifest, indent=1), encoding="utf-8")
    if problems and strict:
        raise SystemExit("Falha no build:\n" + "\n".join(problems))
    return manifest, problems


def read_csv(path: Path):
    with path.open("rb") as fh:
        if path.suffix == ".zst":
            stream = zstandard.ZstdDecompressor().stream_reader(fh)
        else:
            stream = fh
        yield from csv.DictReader(io.TextIOWrapper(stream, encoding="utf-8", newline=""))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("input", type=Path, help="lichess_db_puzzle.csv[.zst]")
    ap.add_argument("--version", required=True, help="data da base (AAAA-MM-DD)")
    ap.add_argument("--out", type=Path, default=Path("app/public/packs"))
    ap.add_argument("--no-strict", action="store_true", help="não falha com poucos puzzles (amostras)")
    args = ap.parse_args()
    manifest, _ = build(read_csv(args.input), args.version, args.out, strict=not args.no_strict)
    total = sum(t["bytes"] for t in manifest["themes"].values())
    print(f"{len(manifest['themes'])} pacotes, {total / 1e6:.1f} MB em {args.out}")


if __name__ == "__main__":
    main()
