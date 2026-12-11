#!/usr/bin/env python3
"""從 LimeZu 素材 zip 擷取遊戲用到的圖，輸出到 public/assets。

用法: python3 tools/build_assets.py <素材zip所在資料夾>
只會輸出實際用到的圖，不會把整包素材放進 repo。
"""
import io, json, os, re, sys, zipfile
import numpy as np
from PIL import Image

SRC = sys.argv[1] if len(sys.argv) > 1 else '/mnt/user-data/uploads/sandboxvilliage'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'assets')

ext = zipfile.ZipFile(os.path.join(SRC, 'modernexteriors-win.zip'))
inte = zipfile.ZipFile(os.path.join(SRC, 'moderninteriors-win.zip'))
ext_names = ext.namelist()
int_names = inte.namelist()

def load(z, name):
    return Image.open(io.BytesIO(z.read(name))).convert('RGBA')

def save(im, rel):
    p = os.path.join(OUT, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    im.save(p, optimize=True)
    return rel

manifest = {'tiles': {}, 'objects': {}, 'char': {}}

# ---------- 地形：把 GameMaker 47 格 autotile 轉成 16 格 marching squares ----------
GM = 'Modern_Exteriors_16x16/Autotiles_16x16/Game_Maker_Studio_Autotiles_Singles_16x16/Game_Maker_Studio_Autotiles_Singles_16x16_{}.png'

def corner_samples(t):
    return [t[1:5, 1:5, :3].reshape(-1, 3).mean(0), t[1:5, 11:15, :3].reshape(-1, 3).mean(0),
            t[11:15, 1:5, :3].reshape(-1, 3).mean(0), t[11:15, 11:15, :3].reshape(-1, 3).mean(0)]

def convert_autotile(set_id):
    """回傳 (16格圖, 純外側地形格圖)。mask 位元: 1=左上 2=右上 4=左下 8=右下，1 表示該角是內側地形。"""
    im = np.array(load(ext, GM.format(set_id))).astype(int)
    tiles = []
    for ty in range(im.shape[0] // 16):
        for tx in range(im.shape[1] // 16):
            t = im[ty*16:ty*16+16, tx*16:tx*16+16]
            tiles.append(None if (t[:, :, 3] < 255).any() else t)
    allc = np.array([c for t in tiles if t is not None for c in corner_samples(t)])
    c0 = allc[allc.sum(1).argmin()]; c1 = allc[allc.sum(1).argmax()]
    for _ in range(30):
        lab = ((allc - c0) ** 2).sum(1) > ((allc - c1) ** 2).sum(1)
        c0, c1 = allc[~lab].mean(0), allc[lab].mean(0)
    # 綠色（草地）當外側
    if c0[1] - max(c0[0], c0[2]) < c1[1] - max(c1[0], c1[2]):
        c0, c1 = c1, c0
    best = {}
    for i, t in enumerate(tiles):
        if t is None: continue
        m = 0
        for k, c in enumerate(corner_samples(t)):
            if ((c - c1) ** 2).sum() < ((c - c0) ** 2).sum(): m |= 1 << k
        px = t[:, :, :3].reshape(-1, 3)
        frac = (((px - c1) ** 2).sum(1) < ((px - c0) ** 2).sum(1)).mean()
        dev = abs(frac - bin(m).count('1') / 4)
        if m not in best or dev < best[m][0]:
            best[m] = (dev, t)
    assert len(best) == 16, f'autotile {set_id} 只找到 {len(best)} 種'
    strip = np.zeros((16, 256, 4), dtype=np.uint8)
    for m in range(16):
        strip[:, m*16:(m+1)*16] = best[m][1]
    return Image.fromarray(strip)

for key, sid in [('dirt', 1), ('water', 3)]:
    manifest['tiles'][key] = save(convert_autotile(sid), f'tiles/{key}.png')

# 草地：第 0 格是素色草地，其後是帶少量花草的變化格（地圖上稀疏點綴）
def grass_tiles():
    ref = np.array(load(ext, GM.format(1))).astype(int)
    im = np.array(load(ext, TS + '1_Terrains_and_Fences_16x16.png')).astype(int)
    found = []
    for ty in range(im.shape[0] // 16):
        for tx in range(im.shape[1] // 16):
            t = im[ty*16:ty*16+16, tx*16:tx*16+16]
            if (t[:, :, 3] < 255).any(): continue
            m = t[:, :, :3].reshape(-1, 3).mean(0)
            if not (m[1] > m[0] + 30 and m[1] > m[2] + 20): continue
            n = len({tuple(p) for p in t[:, :, :3].reshape(-1, 3)})
            found.append((n, tx, ty, t))
    found.sort(key=lambda f: f[0])
    plain = found[0][3]
    base = tuple(np.bincount((plain[:, :, 0] * 65536 + plain[:, :, 1] * 256 + plain[:, :, 2]).ravel()).argmax().__int__().to_bytes(3, 'big'))
    deco, seen = [], set()
    for n, tx, ty, t in found[1:]:
        if not 3 <= n <= 6: continue
        # 只要底色和素色草地相同的
        if (t[:, :, :3].reshape(-1, 3) == base).all(1).mean() < 0.75: continue
        key = t.tobytes()
        if key in seen: continue
        seen.add(key); deco.append(t)
        if len(deco) >= 8: break
    strip = np.concatenate([plain] + deco, axis=1).astype(np.uint8)
    return Image.fromarray(strip)

TS = 'Modern_Exteriors_16x16/ME_Theme_Sorter_16x16/'
g = grass_tiles()
manifest['tiles']['grass'] = save(g, 'tiles/grass.png')
manifest['tiles']['grassVariants'] = g.width // 16

# ---------- 物件 ----------
TS = 'Modern_Exteriors_16x16/ME_Theme_Sorter_16x16/'
OBJECTS = {
    'villa_1': '7_Villas_Singles_16x16/ME_Singles_Villas_16x16_Villa_1.png',
    'villa_2': '7_Villas_Singles_16x16/ME_Singles_Villas_16x16_Villa_2.png',
    'villa_3': '7_Villas_Singles_16x16/ME_Singles_Villas_16x16_Villa_3.png',
    'villa_4': '7_Villas_Singles_16x16/ME_Singles_Villas_16x16_Villa_4.png',
    'villa_5': '7_Villas_Singles_16x16/ME_Singles_Villas_16x16_Villa_5.png',
    'tree_1': '7_Villas_Singles_16x16/ME_Singles_Villas_16x16_Tree_1.png',
    'tree_2': '7_Villas_Singles_16x16/ME_Singles_Villas_16x16_Tree_2.png',
    'tree_3': '7_Villas_Singles_16x16/ME_Singles_Villas_16x16_Tree_3.png',
    'tree_4': '7_Villas_Singles_16x16/ME_Singles_Villas_16x16_Tree_4.png',
    'lemonade_1': '7_Villas_Singles_16x16/ME_Singles_Villas_16x16_Lemonade_Stand_1.png',
    'lemonade_2': '7_Villas_Singles_16x16/ME_Singles_Villas_16x16_Lemonade_Stand_2.png',
    'picnic_1': '7_Villas_Singles_16x16/ME_Singles_Villas_16x16_Picnic_1.png',
    'picnic_5': '7_Villas_Singles_16x16/ME_Singles_Villas_16x16_Picnic_5.png',
    'market': '9_Shopping_Center_and_Markets_Singles_16x16/ME_Singles_Shopping_Center_and_Markets_16x16_Market_Small_10.png',
    'kiosk_icecream': '3_City_Props_Singles_16x16/ME_Singles_City_Props_16x16_Kiosk_Icecream.png',
    'kiosk_coffee': '3_City_Props_Singles_16x16/ME_Singles_City_Props_16x16_Kiosk_Coffee_Cup.png',
    'bench_1': '3_City_Props_Singles_16x16/ME_Singles_City_Props_16x16_Bench_1.png',
    'bench_2': '3_City_Props_Singles_16x16/ME_Singles_City_Props_16x16_Bench_2.png',
    'lamp': '3_City_Props_Singles_16x16/ME_Singles_City_Props_16x16_Street_Lamp_1.png',
    'shrub': '3_City_Props_Singles_16x16/ME_Singles_City_Props_16x16_Shrub_11.png',
    'fountain': '17_Garden_Singles_16x16/ME_Singles_Garden_16x16_Fountain_3_1.png',
    'angel': '17_Garden_Singles_16x16/ME_Singles_Garden_16x16_Angel_Statue_1.png',
    'chapel': '19_Graveyard_Singles_16x16/ME_Singles_Graveyard_16x16_Grace_Chapel.png',
    'cross_1': '19_Graveyard_Singles_16x16/ME_Singles_Graveyard_16x16_Grey_Cross_1.png',
    'cross_3': '19_Graveyard_Singles_16x16/ME_Singles_Graveyard_16x16_Grey_Cross_3.png',
    'dead_tree': '19_Graveyard_Singles_16x16/ME_Singles_Graveyard_16x16_Big_Tree_.png',
}
for key, rel in OBJECTS.items():
    im = load(ext, TS + rel)
    manifest['objects'][key] = {'file': save(im, f'obj/{key}.png'), 'w': im.width, 'h': im.height}

# 動畫物件：營火、小噴泉
ANIM = 'Modern_Exteriors_16x16/Animated_16x16/Animated_sheets_16x16/'
for key, rel, fw, fh in [('campfire', 'Campfire_16x16.png', 16, 32), ('garden_fountain', 'Garden_Fountain_2_16x16.png', 32, 48)]:
    im = load(ext, ANIM + rel)
    manifest['objects'][key] = {'file': save(im, f'obj/{key}.png'), 'w': fw, 'h': fh, 'frames': im.width // fw}

# 森林小鎮用的 Modern Exteriors 物件
EXTRA = {
    'kiosk_mushroom': '3_City_Props_Singles_16x16/ME_Singles_City_Props_16x16_Kiosk_Mushroom_1.png',
    'stump': '11_Camping_Singles_16x16/ME_Singles_Camping_16x16_Stump_1.png',
    'fishing_spot': '11_Camping_Singles_16x16/ME_Singles_Camping_16x16_Fishing_Spot_1.png',
    'lantern': '11_Camping_Singles_16x16/ME_Singles_Camping_16x16_Lantern_1.png',
    'bush_20': '17_Garden_Singles_16x16/ME_Singles_Garden_16x16_Bush_20.png',
    'bush_21': '17_Garden_Singles_16x16/ME_Singles_Garden_16x16_Bush_21.png',
    'bush_22': '17_Garden_Singles_16x16/ME_Singles_Garden_16x16_Bush_22.png',
    'bush_23': '17_Garden_Singles_16x16/ME_Singles_Garden_16x16_Bush_23.png',
}
for i in range(1, 7):
    EXTRA[f'mushrooms_{i}'] = f'11_Camping_Singles_16x16/ME_Singles_Camping_16x16_Mushrooms_{i}.png'
for key, rel in EXTRA.items():
    im = load(ext, TS + rel)
    manifest['objects'][key] = {'file': save(im, f'obj/{key}.png'), 'w': im.width, 'h': im.height}

# Serene Village：小木屋、樹、花、柵欄、石頭、招牌
sv = Image.open(io.BytesIO(zipfile.ZipFile(os.path.join(SRC, 'Serene_Village_revamped_v1.9.zip')).read('SERENE_VILLAGE_REVAMPED/Serene_Village_16x16.png'))).convert('RGBA')
SV = {
    'sv_tree_0': (144, 202, 32, 38), 'sv_tree_1': (176, 202, 32, 38), 'sv_tree_2': (208, 202, 32, 38), 'sv_tree_3': (240, 202, 32, 38),
    'sv_tree_4': (274, 212, 26, 28),
    'sv_flower_red': (33, 194, 14, 13), 'sv_flower_blue': (49, 194, 14, 13), 'sv_flower_yellow': (65, 194, 14, 13),
    'sv_flower_white': (81, 194, 14, 13), 'sv_flower_sky': (97, 194, 14, 13), 'sv_bush': (113, 194, 14, 14),
    'sv_fence': (84, 208, 24, 15), 'sv_sign': (129, 209, 14, 15), 'sv_signpost': (113, 210, 14, 29), 'sv_arrow': (128, 225, 16, 15),
    'sv_mailbox': (81, 288, 14, 16), 'sv_flowerbox_blue': (65, 288, 27, 16), 'sv_flowerbox_yellow': (97, 288, 27, 16),
    'sv_rock_1': (35, 269, 24, 19), 'sv_rock_2': (6, 270, 21, 18), 'sv_rock_big': (32, 296, 28, 23),
    'sv_log': (262, 534, 7, 16), 'sv_logs': (273, 535, 14, 9), 'sv_mushroom': (289, 460, 9, 10),
    'sv_house_red': (99, 336, 56, 59), 'sv_house_red_small': (165, 400, 38, 60), 'sv_house_green': (99, 464, 56, 59),
    'sv_house_green_small': (165, 528, 38, 60), 'sv_house_blue': (99, 592, 56, 59), 'sv_house_blue_small': (165, 656, 38, 60),
    'sv_house_red_wide': (7, 405, 67, 54), 'sv_house_green_wide': (7, 533, 67, 54), 'sv_house_blue_wide': (7, 661, 67, 54),
}
for key, (x, y, w, h) in SV.items():
    im = sv.crop((x, y, x + w, y + h))
    info = {'file': save(im, f'obj/{key}.png'), 'w': w, 'h': h}
    if key.startswith('sv_house'):
        # 門口：最底下幾列不透明像素的中心
        a = np.array(im)[:, :, 3]
        rows = [r for r in range(h - 1, h - 6, -1) if a[r].any()]
        xs = np.where(a[rows[0]] > 0)[0]
        info['door'] = round(float((xs.min() + xs.max() + 1) / 2) / 16, 2)
    manifest['objects'][key] = info

# ---------- 學校 ----------
RB = '1_Interiors/16x16/Room_Builder_subfiles/'
floors = load(inte, RB + 'Room_Builder_Floors_16x16.png')
walls = load(inte, RB + 'Room_Builder_Walls_16x16.png')
manifest['tiles']['floor_wood'] = save(floors.crop((0, 192, 48, 224)), 'tiles/floor_wood.png')
manifest['tiles']['floor_corridor'] = save(floors.crop((192, 544, 240, 576)), 'tiles/floor_corridor.png')
manifest['tiles']['wall'] = save(walls.crop((16, 96, 32, 128)), 'tiles/wall.png')
CL = '1_Interiors/16x16/Theme_Sorter_Singles/5_Classroom_and_Library_Singles/Classroom_and_Library_Singles_{}.png'
for key, num in {'c_chair': 2, 'c_desk': 6, 'c_teacher_desk': 49, 'c_locker': 40, 'c_board': 36, 'c_lunch': 25, 'c_shelf': 47,
                 'c_map': 31, 'c_cork': 33, 'c_globe': 34, 'c_chart': 32}.items():
    im = load(inte, CL.format(num))
    if key == 'c_chair':
        im = im.crop((0, 15, 16, 26))  # 只留椅背，擋住學生下半身
    manifest['objects'][key] = {'file': save(im, f'obj/{key}.png'), 'w': im.width, 'h': im.height}
SC = '13_School_Singles_16x16/ME_Singles_School_16x16_'
for key, rel in {'s_court': 'Basketball_Court_5', 's_soccer': 'Soccer_Court_1', 's_slide': 'School_Yard_Toy_12',
                 's_play': 'School_Yard_Toy_15', 's_swing': 'School_Yard_Toy_7', 's_arch': 'School_Yard_Toy_2',
                 's_flag': 'Flag_1', 's_bench': 'Bench_1', 's_tower': 'Clock_Tower_1', 's_railing': 'School_Railing_1',
                 's_stands': 'Stands_1', 's_ball_b': 'Basketball_Ball_1', 's_ball_s': 'Soccer_Ball_1'}.items():
    cand = [n for n in ext_names if n.startswith(TS + SC) and n.endswith(rel + '.png')]
    im = load(ext, cand[0] if cand else (_ for _ in ()).throw(KeyError(rel)))
    manifest['objects'][key] = {'file': save(im, f'obj/{key}.png'), 'w': im.width, 'h': im.height}

# ---------- 科任教室家具 ----------
TSS = '1_Interiors/16x16/Theme_Sorter_Singles/'
def single(folder, prefix, num):
    cand = [n for n in int_names if n.startswith(TSS + folder + '/') and re.search(rf'_{num}\.png$', n)]
    return load(inte, cand[0])

def stretch(im, w, h, l=3, r=3, t=3, b=10):
    """九宮格拉長：四邊保留，中間重複"""
    a = np.array(im)
    H, W = a.shape[:2]
    cols = list(range(l)) + [l + (i % (W - l - r)) for i in range(w - l - r)] + list(range(W - r, W))
    rows = list(range(t)) + [t + (i % (H - t - b)) for i in range(h - t - b)] + list(range(H - b, H))
    return Image.fromarray(a[np.ix_(rows, cols)])

def recolor_wood(im):
    """把綠色桌面換成木頭色"""
    a = np.array(im).astype(float)
    rgb = a[..., :3]
    green = (rgb[..., 1] > rgb[..., 0] + 15) & (rgb[..., 1] >= rgb[..., 2]) & (a[..., 3] > 0)
    lum = rgb.mean(-1) / 255
    wood = np.stack([255 * (0.55 + lum * 0.9), 255 * (0.35 + lum * 0.75), 255 * (0.18 + lum * 0.45)], -1).clip(0, 255)
    rgb[green] = wood[green]
    return Image.fromarray(a.astype(np.uint8))

from PIL import ImageDraw
def draw_table(w, h, top, mon=False):
    """畫一張乾淨的長方形桌（俯視）：桌面、前緣、桌腳"""
    im = Image.new('RGBA', (w, h)); d = ImageDraw.Draw(im)
    ol = (43, 40, 58, 255)
    hi = tuple(min(255, c + 28) for c in top) + (255,)
    sh = tuple(int(c * 0.72) for c in top) + (255,)
    leg = (88, 84, 104, 255)
    legh = 5
    th = h - legh  # 桌面加前緣的高度
    for lx in ([1, w - 4] + ([w // 2 - 1] if w > 64 else [])):
        d.rectangle([lx, th - 1, lx + 2, h - 1], fill=leg); d.line([lx, h - 1, lx + 2, h - 1], fill=ol)
    d.rectangle([0, 0, w - 1, th - 1], fill=ol)
    d.rectangle([1, 1, w - 2, th - 5], fill=top + (255,))
    d.line([2, 1, w - 3, 1], fill=hi)
    d.rectangle([1, th - 4, w - 2, th - 2], fill=sh)
    if mon:
        big = Image.new('RGBA', (w, h + 8)); big.paste(im, (0, 8)); im = big; d = ImageDraw.Draw(im)
        mx = w // 2 - 8
        d.rectangle([mx + 6, 9, mx + 9, 12], fill=(70, 70, 82, 255))
        d.rectangle([mx, 0, mx + 15, 10], fill=ol)
        d.rectangle([mx + 1, 1, mx + 14, 9], fill=(70, 150, 210, 255))
        d.line([mx + 2, 2, mx + 7, 2], fill=(170, 220, 250, 255))
        d.rectangle([mx + 3, 14, mx + 12, 15], fill=(220, 220, 228, 255))
    return im

GREEN, WOOD = (63, 122, 104), (222, 160, 88)
for key, (w, h, col) in {'c_lab': (32, 48, GREEN), 'c_lab_h': (48, 32, GREEN), 'c_long6': (96, 24, GREEN),
                         'c_table': (32, 48, WOOD), 'c_long2': (32, 24, WOOD), 'c_long7': (112, 24, WOOD)}.items():
    manifest['objects'][key] = {'file': save(draw_table(w, h, col), f'obj/{key}.png'), 'w': w, 'h': h}
def draw_lunch():
    """配膳桌：鋪白布的長桌，上面放鐵餐桶和鐵碗"""
    w, h = 48, 40
    im = draw_table(w, 30, (236, 236, 228))
    big = Image.new('RGBA', (w, h)); big.paste(im, (0, h - 30)); im = big; d = ImageDraw.Draw(im)
    ol = (43, 40, 58, 255)
    steel, light, dark = (176, 184, 196, 255), (226, 232, 240, 255), (118, 126, 140, 255)
    def bucket(x, y, bw=12, bh=13):
        d.rectangle([x, y + 3, x + bw - 1, y + bh - 1], fill=ol)
        d.rectangle([x + 1, y + 3, x + bw - 2, y + bh - 2], fill=steel)
        d.line([x + 2, y + 4, x + 2, y + bh - 3], fill=light)
        d.line([x + bw - 3, y + 4, x + bw - 3, y + bh - 3], fill=dark)
        d.ellipse([x, y, x + bw - 1, y + 6], fill=ol)
        d.ellipse([x + 1, y + 1, x + bw - 2, y + 5], fill=light)
        d.ellipse([x + 3, y + 2, x + bw - 4, y + 4], fill=(205, 140, 70, 255))  # 咖哩
        d.line([x - 1, y + 5, x - 1, y + 7], fill=ol); d.line([x + bw, y + 5, x + bw, y + 7], fill=ol)
    def bowl(x, y, food):
        d.ellipse([x, y, x + 9, y + 6], fill=ol)
        d.ellipse([x + 1, y + 1, x + 8, y + 5], fill=steel)
        d.ellipse([x + 2, y + 1, x + 7, y + 3], fill=food)
        d.point([x + 2, y + 4], fill=light)
    bucket(3, 6); bucket(17, 6)
    bowl(31, 10, (120, 180, 80, 255)); bowl(37, 16, (240, 200, 90, 255)); bowl(30, 19, (200, 90, 70, 255))
    # 湯勺
    d.line([14, 22, 20, 16], fill=dark); d.ellipse([12, 21, 16, 25], fill=steel)
    return im
def draw_podium():
    """講台：木頭講桌，上面有麥克風"""
    im = Image.new('RGBA', (24, 32)); d = ImageDraw.Draw(im)
    ol = (43, 40, 58, 255); wood = (196, 128, 70, 255); hi = (226, 162, 96, 255); sh = (150, 92, 50, 255)
    d.rectangle([1, 10, 22, 31], fill=ol); d.rectangle([2, 11, 21, 30], fill=wood)
    d.rectangle([2, 11, 21, 13], fill=hi); d.rectangle([2, 27, 21, 30], fill=sh)
    d.rectangle([8, 17, 15, 22], fill=sh)
    d.rectangle([0, 8, 23, 11], fill=ol); d.rectangle([1, 9, 22, 10], fill=hi)
    d.line([12, 2, 12, 8], fill=(70, 70, 82, 255)); d.ellipse([10, 0, 14, 4], fill=(40, 40, 48, 255))
    return im
def draw_pcrow(n=10):
    """電腦教室的長排桌：上緣一排螢幕背面（給上排的人），下緣一排螢幕正面（給下排的人）"""
    w, h = n * 32, 44
    im = draw_table(w, 36, (214, 214, 220))
    big = Image.new('RGBA', (w, h)); big.paste(im, (0, h - 36)); im = big; d = ImageDraw.Draw(im)
    ol = (43, 40, 58, 255)
    for i in range(n):
        cx = i * 32 + 16
        # 上排同學的螢幕（我們看到背面）
        d.rectangle([cx - 7, 0, cx + 6, 9], fill=ol); d.rectangle([cx - 6, 1, cx + 5, 8], fill=(150, 152, 166, 255))
        d.rectangle([cx - 2, 10, cx + 1, 12], fill=(90, 90, 104, 255))
        d.rectangle([cx - 6, 13, cx + 5, 14], fill=(240, 240, 244, 255))  # 鍵盤
        # 下排同學的螢幕（我們看到正面）
        y = 19
        d.rectangle([cx - 7, y, cx + 6, y + 10], fill=ol); d.rectangle([cx - 6, y + 1, cx + 5, y + 9], fill=(70, 150, 210, 255))
        d.line([cx - 5, y + 2, cx - 1, y + 2], fill=(170, 220, 250, 255))
        d.rectangle([cx - 2, y + 11, cx + 1, y + 12], fill=(90, 90, 104, 255))
        d.rectangle([cx - 6, y + 14, cx + 5, y + 15], fill=(240, 240, 244, 255))
    return im

def draw_server():
    """伺服器矮櫃"""
    im = Image.new('RGBA', (16, 28)); d = ImageDraw.Draw(im)
    ol = (30, 30, 40, 255)
    d.rectangle([0, 4, 15, 27], fill=ol); d.rectangle([1, 5, 14, 26], fill=(70, 74, 88, 255))
    d.rectangle([1, 5, 14, 7], fill=(100, 104, 120, 255))
    for y in range(10, 25, 4):
        d.line([3, y, 12, y], fill=(40, 42, 52, 255))
        d.point([12, y - 1], fill=(90, 230, 120, 255)); d.point([10, y - 1], fill=(250, 200, 70, 255))
    return im

manifest['objects']['c_pcrow'] = {'file': save(draw_pcrow(), 'obj/c_pcrow.png'), 'w': 320, 'h': 44}
manifest['objects']['c_server'] = {'file': save(draw_server(), 'obj/c_server.png'), 'w': 16, 'h': 28}
manifest['objects']['c_podium'] = {'file': save(draw_podium(), 'obj/c_podium.png'), 'w': 24, 'h': 32}
manifest['objects']['c_serve'] = {'file': save(draw_lunch(), 'obj/c_serve.png'), 'w': 48, 'h': 40}
manifest['objects']['c_pcdesk'] = {'file': save(draw_table(32, 16, WOOD, mon=True), 'obj/c_pcdesk.png'), 'w': 32, 'h': 24}
manifest['objects']['c_counter'] = {'file': save(draw_table(112, 24, WOOD, mon=True), 'obj/c_counter.png'), 'w': 112, 'h': 32}
for key, (folder, num) in {'c_stool': ('7_Art_Singles', 30), 'c_bonsai': ('7_Art_Singles', 21), 'c_easel': ('7_Art_Singles', 38),
                           'c_easel2': ('7_Art_Singles', 35), 'c_plant': ('2_Living_Room_Singles', 13), 'c_plant_s': ('2_Living_Room_Singles', 17),
                           'c_sofa': ('2_Living_Room_Singles', 3), 'c_smalltable': ('2_Living_Room_Singles', 45),
                           'c_cart': ('19_Hospital_SIngles', 62), 'c_bookshelf': ('5_Classroom_and_Library_Singles', 43),
                           'c_cabinet': ('2_Living_Room_Singles', 38), 'c_stall': ('3_Bathroom_Singles', 61),
                           'c_sink': ('3_Bathroom_Singles', 2), 'c_water': ('3_Bathroom_Singles', 123),
                           'c_trash': ('19_Hospital_SIngles', 253), 'c_recycle': ('19_Hospital_SIngles', 254),
                           # 玩家放的道具、午休棉被
                           'i_ball': ('6_Music_and_Sport', 245), 'i_snack': ('10_Birthday_Party_Singles', 26),
                           'i_note': ('5_Classroom_and_Library_Singles', 53), 'i_toy': ('15_Christmas_Singles', 84),
                           'blanket_b': ('4_Bedroom_Singles', 57), 'blanket_p': ('4_Bedroom_Singles', 59)}.items():
    im = single(folder, '', num)
    manifest['objects'][key] = {'file': save(im, f'obj/{key}.png'), 'w': im.width, 'h': im.height}

# ---------- 像素圖示（取代 emoji）----------
ui_full = [n for n in int_names if n.endswith('4_User_Interface_Elements/UI_16x16.png')][0]
ui = load(inte, ui_full)
FX_CROPS = {
    'heart': (98, 11, 110, 25), 'question': (130, 8, 142, 25), 'excl': (146, 11, 158, 25), 'shout': (162, 11, 174, 25),
    'zzz': (178, 10, 190, 24), 'music': (194, 10, 207, 25), 'blush': (242, 11, 254, 25), 'gloom': (274, 10, 287, 25),
    'hammer': (66, 42, 79, 57), 'sparkle': (82, 43, 94, 57), 'notes': (194, 42, 207, 57), 'sun': (226, 42, 239, 57),
    'drop': (242, 41, 255, 58), 'mail': (258, 42, 270, 56), 'anger': (177, 136, 192, 153), 'hit': (162, 136, 175, 152),
    'dots': (209, 81, 222, 96), 'moon': (226, 10, 239, 25),
}
manifest['fx'] = {}
for name, box in FX_CROPS.items():
    manifest['fx'][name] = save(ui.crop(box), f'fx/{name}.png')
for name, (folder, num) in {'ball_basket': ('6_Music_and_Sport', 245), 'ball_soccer': ('6_Music_and_Sport', 87), 'ball_hand': ('6_Music_and_Sport', 86),
                            'gift': ('10_Birthday_Party_Singles', 1)}.items():
    im = single(folder, '', num); bb = im.getbbox(); manifest['fx'][name] = save(im.crop(bb) if bb else im, f'fx/{name}.png')
# 蟑螂：素材裡沒有，依同樣的像素風畫一隻
def draw_roach():
    im = Image.new('RGBA', (12, 9)); d = ImageDraw.Draw(im)
    ol = (36, 22, 14, 255); body = (122, 64, 30, 255); hi = (170, 100, 52, 255)
    for (x0, y0, x1, y1) in [(1, 1, 3, 3), (1, 7, 3, 5), (5, 0, 5, 2), (5, 8, 5, 6), (8, 1, 10, 3), (8, 7, 10, 5)]:
        d.line([x0, y0, x1, y1], fill=ol)
    d.ellipse([2, 2, 9, 6], fill=ol); d.ellipse([3, 3, 8, 5], fill=body); d.line([4, 3, 7, 3], fill=hi)
    d.ellipse([9, 3, 11, 5], fill=ol); d.line([11, 3, 11, 0], fill=ol); d.line([11, 5, 11, 8], fill=ol)
    return im
manifest['fx']['roach'] = save(draw_roach(), 'fx/roach.png')
pig = [n for n in ext_names if n.endswith('Animated_sheets_16x16/Pigeon_16x16.png')]
if pig: manifest['fx']['pigeon'] = save(load(ext, pig[0]), 'fx/pigeon.png')

alt = load(inte, '3_Animated_objects/16x16/spritesheets/animated_blood_altar.png')
manifest['objects']['altar'] = {'file': save(alt, 'obj/altar.png'), 'w': 48, 'h': 64, 'frames': alt.width // 48}

# ---------- 角色零件：只保留第 0~9 列動畫（靜止、待機、走路、睡、坐、手機、推車、撿東西） ----------
CG = '2_Characters/Character_Generator/'
ROWS = 10
LAYERS = {'body': 'Bodies', 'eyes': 'Eyes', 'outfit': 'Outfits', 'hair': 'Hairstyles', 'acc': 'Accessories'}
SKIP_ACC = re.compile(r'(Book|Smartphone)', re.I)
for layer, folder in LAYERS.items():
    names = sorted(n for n in int_names if n.startswith(f'{CG}{folder}/16x16/') and n.endswith('.png'))
    files = []
    for n in names:
        base = os.path.basename(n)[:-4]
        if layer == 'acc' and SKIP_ACC.search(base): continue
        im = load(inte, n).crop((0, 0, 896, 32 * ROWS))
        if im.getbbox() is None: continue
        files.append(save(im, f'char/{layer}/{base}.png'))
    manifest['char'][layer] = files
    print(layer, len(files))

with open(os.path.join(OUT, 'manifest.json'), 'w', encoding='utf-8') as f:
    json.dump(manifest, f, ensure_ascii=False, indent=1)
print('done ->', OUT)
