#!/usr/bin/env python3
"""Build game cards and an audit manifest from a numbered Y-history page export.

The raw page export is intentionally not checked in. To rebuild the cards, save
the page's timeline text as lines in the form ``L123: text`` and pass that file
to this script with ``--input``.
"""

from __future__ import annotations

import argparse
import csv
from datetime import date
import hashlib
import json
import re
import unicodedata
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SOURCE_URL = "https://www.y-history.net/appendix/appendix-yogo-nenpyo.html#18c-ad"
TIMELINE_END_LINE = 6128
# Some numbered text exports truncate the end of the date element. Correct
# only the exact lines from that snapshot; complete source headings need no fix.
HEADING_EXPORT_FIXES = {
    2503: ("1672 3", "1672 3~4"),
    3682: ("1892", "1892~93"),
    3774: ("1898", "1898~99"),
    4676: ("1940 3", "1940 3~4"),
    4706: ("1940 8/3", "1940 8/3~6"),
    5678: ("1986", "1986~91"),
    5792: ("1992 1", "1992 1~2"),
    5929: ("2001 3/2", "2001 3/2~14"),
    5963: ("2005 5", "2005 5~6"),
}


def audited_event_date(raw_date: str, title: str) -> tuple[str, str, str]:
    key = header_key(raw_date)
    if key == "1938 11/9-11" and "水晶の夜" in title:
        return ("1938 11/9-10", "https://encyclopedia.ushmm.org/content/en/article/kristallnacht",
                "主な事件の期間は米国ホロコースト記念博物館の記述を採用")
    if key in {"2001 3/2～14", "2001 3/2~14"} and "バーミヤン" in title:
        return (raw_date, "https://whc.unesco.org/en/list/208/",
                "3月をUNESCOで確認。細かい期間は年表の記載を使用")
    return raw_date, "", ""

DATE_HEADER = re.compile(
    r"^(?:"
    r"\d{1,4}\s+\d{1,2}(?:[/\-]\d{1,2})?"
    r"|\d{1,4}bc\s+\d{1,2}(?:[/\-]\d{1,2})?[*?]?"
    r"|\d{1,4}bc(?:-\d{1,4}bc)?[*?]?"
    r"|\d{1,4}-\d{1,4}bc[*?]?"
    r"|\d{1,4}(?:～|-)\d{1,4}(?:bc)?[*?]?"
    r"|\d+(?:～|-)?\d*(?:万|億)?年前"
    r"|前\d+(?:-前?\d+)?世紀(?:中|末)?[*?]?"
    r"|\d+世紀"
    r"|前\d+年紀"
    r"|\d{1,4}[*?]?"
    r")$",
    re.IGNORECASE,
)


def normalize_digits(value: str) -> str:
    return "".join(str(unicodedata.digit(char)) if char.isdigit() else char for char in value)


def header_key(value: str) -> str:
    value = normalize_digits(value).replace("〜", "～").replace("−", "-").replace("－", "-")
    value = value.replace("\xa0", " ").strip()
    return re.sub(r"\s+", " ", value)


def is_date_header(value: str) -> bool:
    key = header_key(value)
    return bool(key == "〃" or special_date(key) or
                DATE_HEADER.fullmatch(key) or DATE_HEADER.fullmatch(key.replace(" ", "")))


def year_date(year: int, month: int | None = None, day: int | None = None) -> str:
    value = str(year)
    if month is not None:
        value += f"-{month:02d}"
    if day is not None:
        value += f"-{day:02d}"
    return value


def special_date(key: str) -> dict | None:
    """Recognize timeline headings whose punctuation is significant."""
    key = key.replace("～", "~")
    m = re.fullmatch(r"(\d{1,4})[/-](\d{1,2})[/-](\d{1,2})|"
                     r"(\d{1,4}) (\d{1,2})/(\d{1,2})", key)
    if m:
        y, mo, d = map(int, m.groups()[:3] if m[1] else m.groups()[3:])
        try:
            date(y, mo, d)
        except ValueError:
            return None
        return {"date": year_date(y, mo, d), "precision": "day", "dateStatus": "historical"}
    m = re.fullmatch(r"(\d{1,4}) (\d{1,2})/(\d{1,2})[-~](\d{1,2})", key)
    if m:
        y, mo, first, last = map(int, m.groups())
        try:
            if date(y, mo, last) < date(y, mo, first):
                return None
        except ValueError:
            return None
        return {"date": year_date(y, mo, first), "precision": "day-range", "dateStatus": "range",
                "rangeStartDate": year_date(y, mo, first), "rangeEndDate": year_date(y, mo, last)}
    m = re.fullmatch(r"(\d{1,4}) (\d{1,2})~(\d{1,2})", key)
    if m:
        y, first, last = map(int, m.groups())
        if not 1 <= first <= last <= 12:
            return None
        return {"date": year_date(y, first), "precision": "month-range", "dateStatus": "range",
                "rangeStartDate": year_date(y, first), "rangeEndDate": year_date(y, last)}
    m = re.fullmatch(r"(\d{1,4}) (\d{1,2})([/~*?])", key)
    if m:
        y, mo, mark = int(m[1]), int(m[2]), m[3]
        if not 1 <= mo <= 12:
            return None
        qualifier = "頃" if mark in "*?" else "以降" if mark == "~" else ""
        return {"date": year_date(y, mo), "precision": "month",
                "dateStatus": "approximate" if mark in "*?" else "onset" if mark == "~" else "historical",
                **({"dateQualifier": qualifier} if qualifier else {})}
    m = re.fullmatch(r"(\d{1,4}) \*/\*", key)
    if m:
        return {"date": m[1], "precision": "year", "dateStatus": "historical"}
    m = re.fullmatch(r"(\d+)世紀(中|末)頃|(\d+)[-~](\d+)世紀", key)
    if m:
        if m[1]:
            first = int(m[1])
            start = (first - 1) * 100 + (35 if m[2] == "中" else 80)
            end = (first - 1) * 100 + (65 if m[2] == "中" else 100)
        else:
            first, last = int(m[3]), int(m[4])
            start, end = (first - 1) * 100 + 1, last * 100
        if start < 1 or end < start:
            return None
        return {"date": str(round((start + end) / 2)), "precision": "range",
                "dateStatus": "approximate" if m[1] else "century", "dateLabel": key,
                "rangeStartYear": start, "rangeEndYear": end}
    m = re.fullmatch(r"(\d{1,4})([*?]?)([-~])(\d{1,4})([*?]?)", key)
    if m and (m[2] or m[3] == "~"):
        first, last = int(m[1]), int(m[4])
        if len(m[1]) >= 3 and len(m[4]) <= 2:
            last += first // 100 * 100
            if last < first:
                last += 100
        if last < first:
            return None
        approximate = bool(m[2] or m[5])
        return {"date": str(round((first + last) / 2)), "precision": "range",
                "dateStatus": "approximate" if approximate else "range",
                "dateLabel": f"{first}〜{last}年" + ("頃" if approximate else ""),
                "rangeStartYear": first, "rangeEndYear": last}
    return None


def make_date_info(source_date: str, item_text: str = "") -> dict:
    key = header_key(source_date)
    qualifier = ""
    status = "historical"
    precision = "year"
    month = day = None
    range_start = range_end = None
    date_label = None

    # A lifespan or activity period printed before an event title supersedes the
    # point year shown on the preceding line.
    period_prefix = re.match(r"^[～~-](\d+)bc[*?]?\s*(.*)$", item_text, re.IGNORECASE)
    if period_prefix:
        begin = parse_single_year(header_key(source_date))
        finish = -int(period_prefix.group(1))
        if begin is not None:
            range_start, range_end = sorted((begin, finish))
            center = round((range_start + range_end) / 2)
            date_label = f"紀元前{abs(begin)}〜{abs(finish)}年頃"
            return {
                "date": str(center), "precision": "range", "dateLabel": date_label,
                "rangeStartYear": range_start, "rangeEndYear": range_end,
                "dateQualifier": "頃", "dateStatus": "approximate",
            }

    # Irregular headings must not fall through to the previous date.
    irregular = special_date(key)
    if irregular:
        return irregular

    # Exact month/day in the common AD notation: 2014 10/11 or 2014 7.
    match = re.fullmatch(r"(\d{1,4})bc\s+(\d{1,2})(?:[/\-](\d{1,2}))?([*?]?)", key, re.IGNORECASE)
    if match:
        year, month = -int(match.group(1)), int(match.group(2))
        day = int(match.group(3)) if match.group(3) else None
        qualifier = "頃" if match.group(4) else ""
        result = {
            "date": year_date(year, month, day),
            "precision": "day" if day is not None else "month",
            "dateStatus": "approximate" if qualifier else status,
        }
        if qualifier:
            uncertainty = max(1, round(abs(year) * 0.01))
            result.update(dateQualifier=qualifier, rangeStartYear=year - uncertainty, rangeEndYear=year + uncertainty)
        return result

    match = re.fullmatch(r"(\d{1,4})\s+(\d{1,2})(?:[/\-](\d{1,2}))?", key)
    if match:
        year, month = int(match.group(1)), int(match.group(2))
        day = int(match.group(3)) if match.group(3) else None
        return {
            "date": year_date(year, month, day),
            "precision": "day" if day is not None else "month",
            "dateStatus": status,
        }

    # BCE year ranges, including 1200-800bc and 431bc-404bc.
    match = re.fullmatch(r"(\d+)bc-(\d+)bc[*?]?", key, re.IGNORECASE)
    if not match:
        match = re.fullmatch(r"(\d+)-(\d+)bc[*?]?", key, re.IGNORECASE)
    if match:
        first, second = -int(match.group(1)), -int(match.group(2))
        range_start, range_end = sorted((first, second))
        center = round((range_start + range_end) / 2)
        qualifier = "頃" if key.endswith(("*", "?")) else ""
        date_label = f"紀元前{abs(first)}〜{abs(second)}年{qualifier}"
        return {
            "date": str(center), "precision": "range", "dateLabel": date_label,
            "rangeStartYear": range_start, "rangeEndYear": range_end,
            "dateQualifier": qualifier,
            "dateStatus": "approximate" if qualifier else "range",
        }

    # Ordinary era spans such as 51-57.
    match = re.fullmatch(r"(\d{1,4})-(\d{1,4})([*?]?)", key)
    if match:
        first_text, second_text = match.group(1), match.group(2)
        first, second = int(first_text), int(second_text)
        # Y-history abbreviates a same-century end year (1937-38, 1959-61).
        if len(first_text) >= 3 and len(second_text) <= 2:
            second = (first // 100) * 100 + second
            if second < first:
                second += 100
        range_start, range_end = sorted((first, second))
        qualifier = "頃" if match.group(3) else ""
        center = round((range_start + range_end) / 2)
        return {
            "date": str(center), "precision": "range",
            "dateLabel": f"{range_start}〜{range_end}年{qualifier}",
            "rangeStartYear": range_start, "rangeEndYear": range_end,
            "dateQualifier": qualifier,
            "dateStatus": "approximate" if qualifier else "range",
        }

    # Ranges expressed as 2500〜1500bc* without a second bc suffix.
    match = re.fullmatch(r"(\d+)[～-](\d+)(?:bc)?([*?]?)", key, re.IGNORECASE)
    if match and "bc" in key.lower():
        first, second = -int(match.group(1)), -int(match.group(2))
        range_start, range_end = sorted((first, second))
        qualifier = "頃" if match.group(3) else ""
        center = round((range_start + range_end) / 2)
        date_label = f"紀元前{abs(first)}〜{abs(second)}年{qualifier}"
        return {
            "date": str(center), "precision": "range", "dateLabel": date_label,
            "rangeStartYear": range_start, "rangeEndYear": range_end,
            "dateQualifier": qualifier,
            "dateStatus": "approximate" if qualifier else "range",
        }

    # Century ranges and specific points within a century.
    match = re.fullmatch(r"前(\d+)(?:-前?(\d+))?世紀(中|末)?[*?]?", key)
    if match:
        first = int(match.group(1))
        second = int(match.group(2) or first)
        bounds = (-first * 100, -(first - 1) * 100 - 1,
                  -second * 100, -(second - 1) * 100 - 1)
        range_start, range_end = min(bounds), max(bounds)
        marker = match.group(3)
        if marker == "中" and first == second:
            center = -first * 100 + 50
            range_start, range_end = center - 15, center + 15
        elif marker == "末" and first == second:
            range_start, range_end = -first * 100 + 80, -(first - 1) * 100 - 1
            center = round((range_start + range_end) / 2)
        else:
            center = round((range_start + range_end) / 2)
        date_label = f"紀元前{first}世紀"
        if second != first:
            date_label += f"〜{second}世紀"
        if marker:
            date_label += marker
        qualifier = "頃" if key.endswith(("*", "?")) else ""
        date_label += qualifier
        return {
            "date": str(center), "precision": "range", "dateLabel": date_label,
            "rangeStartYear": range_start, "rangeEndYear": range_end,
            "dateQualifier": qualifier,
            "dateStatus": "approximate" if qualifier else "century",
        }

    # Millennium headings such as 前7000年紀.
    match = re.fullmatch(r"前(\d+)年紀", key)
    if match:
        millennium = int(match.group(1))
        range_start, range_end = -millennium, -(millennium - 1000 + 1)
        center = round((range_start + range_end) / 2)
        return {
            "date": str(center), "precision": "range",
            "dateLabel": f"紀元前{millennium}年紀",
            "rangeStartYear": range_start, "rangeEndYear": range_end,
            "dateStatus": "millennium",
        }

    # A millennium or date range measured in years before present.
    match = re.fullmatch(r"(\d+)(?:[～-](\d+))?(万|億)?年前", key)
    if match:
        factor = 10_000 if match.group(3) == "万" else 100_000_000 if match.group(3) == "億" else 1
        first = int(match.group(1)) * factor
        second = int(match.group(2)) * factor if match.group(2) else first
        range_start, range_end = sorted((-first, -second))
        if first == second:
            uncertainty = max(1, round(first * 0.01))
            range_start, range_end = -first - uncertainty, -first + uncertainty
        center = round((range_start + range_end) / 2)
        label = key.replace("～", "〜") + ("頃" if first == second else "")
        return {
            "date": str(center), "precision": "range", "dateLabel": label,
            "rangeStartYear": range_start, "rangeEndYear": range_end,
            "dateQualifier": "頃" if first == second else "",
            "dateStatus": "approximate" if first == second else "range",
        }

    # Exact BCE year, with source markers retained as uncertainty metadata.
    match = re.fullmatch(r"(\d+)bc([*?]?)", key, re.IGNORECASE)
    if match:
        year, marker = -int(match.group(1)), match.group(2)
        qualifier = "頃" if marker else ""
        uncertainty = max(1, round(abs(year) * (0.05 if marker == "?" else 0.01))) if marker else 0
        result = {"date": str(year), "precision": "year", "dateStatus": "approximate" if marker else status}
        if qualifier:
            result.update(dateQualifier=qualifier, rangeStartYear=year - uncertainty, rangeEndYear=year + uncertainty)
        return result

    # An AD year with an optional estimate marker.
    match = re.fullmatch(r"(\d{1,4})([*?]?)", key)
    if match:
        year, marker = int(match.group(1)), match.group(2)
        result = {"date": str(year), "precision": "year", "dateStatus": "approximate" if marker else status}
        if marker:
            uncertainty = max(1, round(abs(year) * (0.05 if marker == "?" else 0.01)))
            result.update(dateQualifier="頃", rangeStartYear=year - uncertainty, rangeEndYear=year + uncertainty)
        return result

    # A post-antiquity century notation such as 3世紀.
    match = re.fullmatch(r"(\d+)世紀", key)
    if match:
        century = int(match.group(1))
        range_start = max(1, (century - 1) * 100 + 1)
        range_end = century * 100
        return {
            "date": str(round((range_start + range_end) / 2)), "precision": "range",
            "dateLabel": f"{century}世紀", "rangeStartYear": range_start,
            "rangeEndYear": range_end, "dateStatus": "century",
        }

    raise ValueError(f"Unsupported timeline date: {source_date!r}")


def parse_single_year(value: str) -> int | None:
    key = header_key(value)
    match = re.match(r"(\d+)bc", key, re.IGNORECASE)
    if match:
        return -int(match.group(1))
    match = re.match(r"(\d{1,4})", key)
    return int(match.group(1)) if match else None


def clean_title(raw: str) -> str:
    value = re.sub(r"【\d+†([^】]+)】", r"\1", raw)
    value = re.sub(r"【[^】]*】", "", value)
    value = re.sub(r"\[[^\]]*\]", "", value)
    # The index follows many event titles with linked keywords after an arrow.
    value = re.split(r"\s*→\s*", value, maxsplit=1)[0]
    # Remove period annotations from the card label; the event's anchor date is
    # kept separately in the date fields.
    value = re.sub(r"^[～〜~]\s*(?:前)?\d{1,4}世紀[*?]?\s*", "", value)
    value = re.sub(
        r"[（(]?\s*[～〜~]\s*(?:前)?\d{1,4}(?:[/\-]\d{1,2})?(?:bc)?(?:年|世紀)?[*?]?(?:頃|まで)?[)）]?\s*$",
        "", value, flags=re.IGNORECASE,
    )
    value = value.replace("\xa0", " ").replace("　", " ")
    value = re.sub(r"\s+", " ", value).strip()
    value = re.sub(r"[。．]+$", "", value).strip()
    value = value.replace("。。", "。")
    return value


def region_and_scope(title: str, year: int) -> tuple[str, str]:
    text = title
    region_rules = [
        ("oceania", "オセアニア", ["オセアニア", "オーストラリア", "ニュージーランド", "マオリ", "太平洋諸島", "ポリネシア", "メラネシア"]),
        ("americas", "アメリカ大陸", ["アメリカ大陸", "北米", "南米", "北アメリカ", "南アメリカ", "中南米", "アメリカ合衆国", "アメリカ", "メキシコ", "マヤ", "アステカ", "インカ", "アンデス", "ブラジル", "ハイチ", "キューバ", "カリブ", "ペルー", "コロンブス", "カナダ", "ベネズエラ", "ボリビア"]),
        ("africa", "アフリカ", ["アフリカ", "サハラ", "コンゴ", "スワヒリ", "アクスム", "エチオピア", "ジンバブエ", "マリ帝国", "ガーナ王国", "ソンガイ", "ソコト", "マグリブ", "アルジェリア", "チュニジア", "南アフリカ", "トランスヴァール", "モロッコ", "ナイル上流", "カルタゴ", "クシュ", "メロエ"]),
        ("south-asia", "南アジア", ["南アジア", "インド", "ガンジス", "インダス", "アーリヤ", "ヴェーダ", "マウリヤ", "グプタ", "デリー", "ムガル", "バラモン", "ヒンドゥー", "スリランカ", "セイロン", "パキスタン", "バングラデシュ", "パンジャーブ", "シク教", "釈迦", "ガウタマ", "シッダールタ", "ジャイナ", "ヴァルダマーナ", "マガダ", "アショーカ"]),
        ("southeast-asia", "東南アジア", ["東南アジア", "ベトナム", "カンボジア", "シャム", "タイ王国", "タイ族", "ビルマ", "ミャンマー", "マレー", "インドネシア", "スマトラ", "ジャワ", "マジャパヒト", "クメール", "アンコール", "チャンパ", "扶南", "アユタヤ", "パガン", "シュリーヴィジャヤ", "マラッカ", "バンテン", "ラオス"]),
        ("central-asia", "中央アジア", ["中央アジア", "モンゴル", "突厥", "契丹", "匈奴", "フン族", "ティムール", "サマルカンド", "ウイグル", "キルギス", "カザフ", "タリム", "ホラズム", "シルクロード"]),
        ("east-asia", "東アジア", ["東アジア", "日本", "倭国", "大和", "幕府", "将軍", "天皇", "中国", "黄河", "長江", "秦", "漢", "唐", "宋", "隋", "殷", "魯", "中原", "朝鮮", "高麗", "新羅", "百済", "渤海", "元寇", "琉球", "甲骨", "春秋", "戦国", "洛邑", "鎬京", "呉越", "孔子", "孟子", "儒教", "焚書", "坑儒", "始皇帝", "劉邦", "項羽", "司馬遷", "朱熹", "科挙", "秦朝", "秦王朝", "秦の", "秦が", "秦始皇", "漢朝", "漢王朝", "漢の", "漢が", "漢帝国", "漢字", "唐朝", "唐王朝", "唐の", "唐が", "宋朝", "宋王朝", "宋の", "宋が", "明朝", "明王朝", "明の", "明が", "明代", "清朝", "清王朝", "清代", "清末", "元朝", "元王朝", "元の", "元が", "元代", "隋王朝", "隋の", "隋が", "周朝", "周王朝", "周の", "周が", "殷墟", "殷朝", "殷の", "殷が", "商朝", "商王朝", "商の", "商が", "魯国"]),
        ("islamic-world", "イスラーム世界", ["イスラーム", "イスラム", "ムハンマド", "アラブ", "カリフ", "オスマン", "アッバース", "ウマイヤ", "サラディン", "コーラン", "クルアーン", "メッカ", "メディナ", "スンナ", "シーア"]),
        ("west-asia", "西アジア", ["西アジア", "エジプト", "ナイル", "ファラオ", "ピラミッド", "メソポタミア", "バビロン", "シュメール", "アッカド", "アッシリア", "カルデア", "チグリス", "ユーフラテス", "イラン", "ペルシア", "ペルシャ", "アケメネス", "ササン", "サファヴィー", "イスラエル", "ユダヤ", "ヘブライ", "シリア", "ヒッタイト", "アナトリア", "リディア", "パレスチナ", "エルサレム", "イラク", "ハンムラビ", "キュロス", "メディア", "エラム", "ペルセポリス", "パルティア", "フェニキア", "アラム", "ダマスクス", "ゾロアスター"]),
        ("europe", "ヨーロッパ", ["ヨーロッパ", "ギリシア", "ギリシャ", "アテネ", "スパルタ", "イオニア", "ホメロス", "ヘシオドス", "オリンピック", "ペロポネソス", "マケドニア", "アレクサンドロス", "ソクラテス", "プラトン", "アリストテレス", "ヘロドトス", "トゥキディデス", "ローマ", "イタリア", "ポエニ戦争", "共和政", "コンスル", "ハンニバル", "フランス", "イギリス", "イングランド", "ドイツ", "プロイセン", "スペイン", "ポルトガル", "ロシア", "オランダ", "ネーデルラント", "オーストリア", "ハンガリー", "スウェーデン", "スイス", "ポーランド", "デンマーク", "ノルウェー", "フィンランド", "ブルガリア", "ルーマニア", "セルビア", "ビザンツ", "コンスタンティノープル", "神聖ローマ"]),
    ]
    human_markers = ("人類", "猿人", "原人", "旧人", "新人", "ホモ＝", "ホモ=", "ネアンデルタール", "クロマニョン")
    if year < -3000 and any(word in text for word in human_markers):
        return ("アフリカ" if "アフリカ" in text else "世界"), "prehistory"
    for scope, region, words in region_rules:
        if any(word in text for word in words):
            if year >= 1700:
                return region, scope_for_year(year)
            return region, scope
    if year < -3000 and any(word in text for word in (
        "石器", "狩猟採集", "農耕・牧畜", "道具", "火の使用", "言語", "洞穴絵画", "人類の移動",
    )):
        return "世界", "prehistory"
    if year >= 1700:
        return "世界", scope_for_year(year)
    if any(word in text for word in ("交易", "貿易", "交流", "海上", "陸路", "大航海", "シルクロード", "人類の移動", "伝播", "東西")):
        return "世界", "cross-regional"
    return "世界", "cross-regional"


def scope_for_year(year: int) -> str:
    if year < 1700:
        return "cross-regional"
    if year < 1760:
        return "eighteenth-century"
    if year < 1789:
        return "industrial-revolution"
    if year < 1816:
        return "french-revolution"
    if year < 1849:
        return "vienna-order"
    if year < 1914:
        return "imperialism"
    if year < 1924:
        return "world-war-one"
    if year < 1939:
        return "mass-society"
    if year < 1947:
        return "world-war-two"
    if year < 1961:
        return "early-cold-war"
    if year < 1980:
        return "cold-war-growth"
    if year < 1992:
        return "cold-war-end"
    return "globalization-era"


def theme_for(title: str) -> str:
    if re.search(r"戦争|戦い|侵攻|征服|占領|反乱|戦役|蜂起|討伐|攻撃|空爆", title):
        return "戦争・紛争"
    if re.search(r"宗教|仏教|キリスト|イスラーム|イスラム|神学|聖典|教派|宗派", title):
        return "宗教・思想"
    if re.search(r"貿易|交易|通商|経済|産業|工業|市場|会社|金融|銀行|鉄道|航路", title):
        return "経済・交流"
    if re.search(r"発明|技術|科学|出版|印刷|文学|文化|美術|絵画|建造|大学|学問|機械", title):
        return "技術・文化"
    if re.search(r"法|条約|憲法|改革|制度|議会|選挙|国際連盟|国連|外交|会議", title):
        return "政治・制度"
    if re.search(r"建国|成立|即位|王朝|共和国|帝国|都|統一|独立|併合|王国", title):
        return "国家形成"
    return "社会・文化"


def stable_id(source_line: int, title: str, source_date: str, duplicate_index: int) -> str:
    key = f"{source_line}|{source_date}|{duplicate_index}|{title}"
    return "yh-" + hashlib.sha1(key.encode("utf-8")).hexdigest()[:13]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True, type=Path, help="Numbered source text export")
    parser.add_argument("--output", type=Path, default=ROOT / "data")
    args = parser.parse_args()

    numbered = []
    for line in args.input.read_text(encoding="utf-8").splitlines():
        match = re.match(r"(\d+):\s?(.*)$", line)
        if match:
            number, value = int(match.group(1)), match.group(2)
            old, corrected = HEADING_EXPORT_FIXES.get(number, (None, None))
            numbered.append((number, corrected if old == header_key(value) else value))
    headers = [i for i, (number, text) in enumerate(numbered)
               if 50 <= number <= TIMELINE_END_LINE and is_date_header(text)]

    modern, premodern, coverage = [], [], []
    seen_ids = set()
    effective_date = None
    for header_pos, index in enumerate(headers):
        source_line, raw_date = numbered[index]
        if header_key(raw_date) == "〃":
            if effective_date is None:
                raise ValueError("Repeated date without an earlier date")
            raw_date = effective_date
        else:
            effective_date = raw_date
        next_line = numbered[headers[header_pos + 1]][0] if header_pos + 1 < len(headers) else TIMELINE_END_LINE + 1
        for item_line, raw_item in numbered:
            if item_line <= source_line or item_line >= next_line:
                continue
            if item_line > TIMELINE_END_LINE or not raw_item.strip():
                continue
            title = clean_title(raw_item)
            if "†▲" in raw_item or title.startswith(("###", "* ")):
                coverage.append({
                    "source_line": item_line, "source_date": raw_date.strip(),
                    "source_item": title, "decision": "excluded",
                    "event_id": "", "scope": "", "date_precision": "",
                    "notes_or_exclusion_reason": "世紀別・年代別の移動用見出し",
                })
                continue
            if not title:
                continue

            date_input, secondary_source, note = audited_event_date(raw_date.strip(), title)
            info = make_date_info(date_input, raw_item.strip())
            # Remove an inline end-of-period cue already captured in the date.
            title = re.sub(r"^[～~-]\d+bc[*?]?\s*", "", title, flags=re.IGNORECASE).strip()
            if not title:
                coverage.append({
                    "source_line": item_line, "source_date": raw_date.strip(),
                    "source_item": "", "decision": "excluded",
                    "event_id": "", "scope": "", "date_precision": info["precision"],
                    "notes_or_exclusion_reason": "年代情報のみで歴史事象の名称がない",
                })
                continue
            year_match = re.match(r"-?\d+", info["date"])
            if not year_match:
                raise ValueError(f"Unsupported normalized date: {info['date']!r}")
            event_year = int(year_match.group(0))
            region, scope = region_and_scope(title, event_year)
            event = {
                "id": stable_id(item_line, title, raw_date.strip(), len(seen_ids)),
                **info,
                "title": title,
                "region": region,
                "scope": scope,
                "theme": theme_for(title),
                "source": SOURCE_URL,
                "sourceLine": item_line,
            }
            if 1700 <= event_year < 1914:
                event["unit"] = "B"
            elif 1914 <= event_year < 1947:
                event["unit"] = "C"
            elif event_year >= 1947:
                event["unit"] = "D"
            while event["id"] in seen_ids:
                event["id"] += "x"
            seen_ids.add(event["id"])
            (premodern if event_year < 1700 else modern).append(event)
            coverage.append({
                "source_line": item_line, "source_date": raw_date.strip(),
                "source_item": title, "decision": "registered",
                "event_id": event["id"], "scope": scope,
                "date_precision": info["precision"],
                "secondary_source": secondary_source,
                "notes_or_exclusion_reason": note,
            })

    args.output.mkdir(parents=True, exist_ok=True)
    (args.output / "events.json").write_text(json.dumps(modern, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    (args.output / "pre-modern-events.json").write_text(json.dumps(premodern, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    with (args.output / "yhistory-coverage.csv").open("w", newline="", encoding="utf-8-sig") as handle:
        writer = csv.DictWriter(handle, fieldnames=[
            "source_line", "source_date", "source_item", "decision", "event_id",
            "scope", "date_precision", "secondary_source", "reviewed_by",
            "reviewed_at", "notes_or_exclusion_reason",
        ])
        writer.writeheader()
        for row in coverage:
            writer.writerow({
                "secondary_source": "", "reviewed_by": "", "reviewed_at": "", **row,
            })
    print(f"modern={len(modern)} premodern={len(premodern)} total={len(modern)+len(premodern)} coverage={len(coverage)}")


if __name__ == "__main__":
    main()
