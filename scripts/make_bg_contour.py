"""배경 등고선 그림(img/bg-contour.svg)을 만든다 — 2026-12-09 사용자 선택 '정적 배경 C 등고선'.

오른쪽 아래·오른쪽 위 두 봉우리(+ 왼쪽 아래 낮은 언덕)의 높이 지도를 격자로 재고, 높이 13단계의 등고선을 잇는다.
네 번째 선마다 진하게(불투명도 1), 나머지는 0.6. 선 색은 여기서 정하지 않는다 — 앱은 이 그림을 가림판(mask)으로만 쓰고,
색·진하기는 테마 토큰 --app-contour(style.css)가 정한다. 모양을 바꿀 때만 다시 돌린다:
    python3 scripts/make_bg_contour.py
"""
import math
from pathlib import Path

W, H, STEP = 1600, 1000, 10
PEAKS = [(1340, 860, 330, 260, 1.0), (1180, 90, 300, 210, .78), (260, 1080, 420, 240, .55), (760, 520, 520, 380, .22)]
LEVELS = [0.12 + 0.075 * k for k in range(13)]


def field(x, y):
    f = sum(a * math.exp(-((x - cx) ** 2 / (2 * sx * sx) + (y - cy) ** 2 / (2 * sy * sy))) for cx, cy, sx, sy, a in PEAKS)
    return f + .035 * math.sin(x / 170 + y / 260) + .025 * math.sin(x / 97 - y / 140 + 1.3)


def contour_lines():
    nx, ny = W // STEP + 1, H // STEP + 1
    F = [[field(i * STEP, j * STEP) for i in range(nx)] for j in range(ny)]
    lines = []
    for lv in LEVELS:
        segs = []
        for j in range(ny - 1):
            for i in range(nx - 1):
                v = [F[j][i], F[j][i + 1], F[j + 1][i + 1], F[j + 1][i]]
                pts = [(i * STEP, j * STEP), ((i + 1) * STEP, j * STEP), ((i + 1) * STEP, (j + 1) * STEP), (i * STEP, (j + 1) * STEP)]
                cross = []
                for k in range(4):
                    a, b = v[k], v[(k + 1) % 4]
                    if (a < lv) != (b < lv):
                        t = (lv - a) / (b - a)
                        p, q = pts[k], pts[(k + 1) % 4]
                        cross.append((round(p[0] + t * (q[0] - p[0]), 1), round(p[1] + t * (q[1] - p[1]), 1)))
                if len(cross) == 2:
                    segs.append((cross[0], cross[1]))
                elif len(cross) == 4:
                    segs += [(cross[0], cross[1]), (cross[2], cross[3])]
        adj = {}
        for s in segs:
            for p in s:
                adj.setdefault(p, []).append(s)
        used = set()
        for s in segs:
            if id(s) in used:
                continue
            used.add(id(s))
            line = [s[0], s[1]]
            for end in (1, 0):
                while True:
                    p = line[-1] if end == 1 else line[0]
                    nxt = [t for t in adj.get(p, []) if id(t) not in used]
                    if not nxt:
                        break
                    t = nxt[0]
                    used.add(id(t))
                    q = t[1] if t[0] == p else t[0]
                    if end == 1:
                        line.append(q)
                    else:
                        line.insert(0, q)
            if len(line) > 6:
                lines.append(line[::2] if len(line) > 40 else line)
    return lines


def path_d(L):
    d = 'M%.0f %.0f' % L[0]
    for k in range(1, len(L) - 1):
        mx, my = (L[k][0] + L[k + 1][0]) / 2, (L[k][1] + L[k + 1][1]) / 2
        d += 'Q%.0f %.0f %.0f %.0f' % (L[k][0], L[k][1], mx, my)
    return d + 'L%.0f %.0f' % L[-1]


def main():
    # SVG(XML) 주석 안에는 '--' 를 쓸 수 없다 — 쓰면 그림 전체가 깨져 배경이 안 나온다
    minor = " stroke-opacity='.6'"
    paths = ''.join("<path d='%s'%s/>" % (path_d(L), '' if k % 4 == 0 else minor) for k, L in enumerate(contour_lines()))
    svg = ("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1600 1000' preserveAspectRatio='xMidYMid slice'>"
           "<!-- 배경 등고선: 가림판(mask) 전용, 색은 style.css 토큰 app-contour. scripts/make_bg_contour.py 로 만든다 -->"
           f"<g fill='none' stroke='#000' stroke-width='1.1'>{paths}</g></svg>\n")
    out = Path(__file__).resolve().parent.parent / 'img' / 'bg-contour.svg'
    out.write_text(svg, encoding='utf-8')
    print(out, len(svg.encode()), 'bytes')


if __name__ == '__main__':
    main()
