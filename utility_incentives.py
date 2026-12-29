"""Crosswalk to DOE's Alternative Fuels Data Center. No customer location required."""

from hashlib import sha256
from html.parser import HTMLParser
from pathlib import Path
from urllib.request import urlopen

URL = "https://afdc.energy.gov/laws/utility-incentives"
# Provider-level programs can span several jurisdictions. Reviewed AFDC utility
# identifiers are scoped to EIA state profiles. Never match on name at runtime.
# fmt: off
PROVIDERS = {
    "207-CA": 1, "590-CA": 2, "1050-CA": 3, "2507-CA": 4, "11208-CA": 6,
    "14328-CA": 7, "14534-CA": 9, "16534-CA": 10, "16609-CA": 11, "17609-CA": 12,
    "57483-CA": 14, "19281-CA": 15, "213-AK": 16, "219-AK": 17, "3522-AK": 18,
    "195-AL": 19, "16572-AZ": 20, "24211-AZ": 21, "803-AZ": 22, "7787-CO": 24,
    "8773-CO": 25, "16616-CO": 26, "13831-CT": 27, "17612-CA": 33, "9324-IN": 35,
    "9324-MI": 35, "5027-DE": 36, "5027-MD": 36, "5070-DE": 37, "15270-DC": 40,
    "15270-MD": 40, "9617-FL": 41, "10376-FL": 42, "14610-FL": 43, "6455-FL": 45,
    "15470-IN": 45, "3542-OH": 45, "7140-GA": 46, "9273-IN": 51, "814-AR": 56,
    "11241-LA": 56, "12685-MS": 56, "55937-TX": 56, "17698-AR": 58, "17698-LA": 58,
    "17698-TX": 58, "1167-MD": 60, "2144-MA": 61, "11804-MA": 63, "13573-NY": 63,
    "4254-MI": 64, "5109-MI": 65, "14232-MN": 68, "14232-ND": 68, "14232-SD": 68,
    "10618-MN": 69, "15466-CO": 70, "13781-MN": 70, "13780-WI": 70, "17718-NM": 70,
    "17718-TX": 70, "689-MN": 73, "16368-MN": 74, "13337-NE": 78, "17642-NE": 79,
    "13407-NV": 80, "17166-NV": 80, "13441-NH": 81, "3249-NY": 83, "4226-NY": 84,
    "13511-NY": 85, "14154-NY": 86, "16183-NY": 87, "2982-NC": 89, "14062-OK": 94,
    "15248-OR": 97, "6022-OR": 98, "14354-CA": 99, "14354-OR": 99, "14354-WA": 99,
    "3264-OR": 101, "4743-OR": 102, "5487-PA": 103, "14940-PA": 104, "18642-GA": 105,
    "18642-KY": 105, "18642-NC": 105, "10421-TN": 106, "16604-TX": 107, "1015-TX": 108,
    "19490-TX": 110, "14354-ID": 111, "14354-UT": 111, "14354-WY": 111, "2548-VT": 112,
    "19791-VT": 113, "7601-VT": 114, "27316-VT": 115, "19876-VA": 117, "733-VA": 118,
    "733-WV": 118, "18429-WA": 120, "3660-WA": 121, "17470-WA": 122, "11479-WI": 123,
    "17543-SC": 140, "61432-CA": 141, "6335-OH": 142, "15477-NJ": 143, "963-NJ": 145,
    "18454-FL": 147, "40228-VA": 149, "15023-NC": 151, "12686-MS": 153, "17637-MD": 154,
    "38084-MI": 155, "10370-MO": 157, "21538-AZ": 159, "9726-NJ": 160, "15340-MI": 163,
    "3436-MI": 164, "12647-MN": 166, "6452-FL": 167, "19497-CT": 168, "17127-MA": 169,
    "56697-IL": 170, "4110-IL": 175, "20169-WA": 179, "13640-VA": 184, "12929-IN": 187,
    "17599-IN": 189, "8000-IN": 194, "16868-WA": 230, "18448-WA": 235, "16865-GA": 246,
    "19219-GA": 258, "3081-GA": 264, "3916-GA": 267, "7090-GA": 274, "9601-GA": 275,
    "44372-TX": 294, "5701-NM": 295, "5701-TX": 295, "1175-TX": 300, "7752-TX": 333,
    "12341-IA": 357, "13216-TN": 364, "4624-TN": 372, "13825-CT": 376, "1179-ME": 381,
    "13058-CO": 384, "19499-CO": 385, "9336-CO": 386, "21002-SC": 390, "16751-MO": 397,
    "20363-MO": 398, "22646-MO": 399, "4675-MO": 402, "6181-MO": 403, "12651-MN": 412,
    "20996-MN": 418, "25177-MN": 420, "3400-MN": 421, "5574-MN": 422, "691-MN": 425,
    "16854-KS": 437, "14063-OK": 446, "3226-OK": 454, "60482-OK": 459, "3265-LA": 465,
    "5202-LA": 466, "14717-NC": 474, "19981-NC": 484, "2651-OH": 487, "10668-OH": 500,
    "14006-OH": 502, "15054-OH": 505, "18997-OH": 509, "19501-OH": 510, "11586-MA": 519,
    "12477-MA": 521, "13679-MA": 522, "1523-MA": 523, "19979-MA": 527, "4147-MA": 528,
    "5480-MA": 529, "7723-MA": 532, "11624-MA": 536, "13208-IL": 540, "1325-IL": 541,
    "17697-IL": 543, "4362-IL": 555, "9216-CA": 564, "14401-CA": 567, "56224-CA": 569,
    "16295-CA": 571, "13481-WI": 601, "13963-WI": 608, "17868-WI": 612, "18336-WI": 613,
    "20847-WI": 614, "20860-WI": 615, "5417-WI": 617, "15344-WI": 618, "11171-NY": 621,
    "15474-OK": 666, "392-MI": 669,
}
# fmt: on

TOPICS = {
    "EV Managed Charging Program": "Managed charging",
    "EV Time-of-Use (TOU) Rate": "Time-of-use charging",
    "EV Charger Deployment Pilot Programs": "Charger pilot",
    "EV Direct Current (DC) Fast Charging Station Installation Rebate": "Fast charger installation",
    "EV Direct Current (DC) Fast Charging Station Purchase Rebate": "Fast charger purchase",
    "EV Level 2 Charging Station Installation Rebate": "Level 2 installation",
    "EV Level 2 Charging Station Purchase Rebate": "Level 2 purchase",
    "Make-Ready or Pre-Wiring Rebate for EV Chargers": "Charger wiring",
    "New EV Rebate": "New EV",
    "Pre-Owned EV Rebate": "Used EV",
    "Fleet Electrification Assessment": "Fleet assessment",
    "Off-Road EV Equipment Rebates": "Off-road equipment",
}


class Incentives(HTMLParser):
    def __init__(self):
        super().__init__()
        self.rows = {}
        self.heading = None
        self.sector = self.topic = ""

    def handle_starttag(self, tag, attrs):
        if tag in {"h2", "h3"}:
            self.heading = []
        if tag == "a" and self.topic and self.sector:
            url = dict(attrs).get("href") or ""
            if url.startswith("/laws/utilities/") and url.split("/")[-1].isdigit():
                code = int(url.split("/")[-1])
                section = self.rows.setdefault(code, {}).setdefault(self.sector, [])
                if self.topic not in section:
                    section.append(self.topic)

    def handle_data(self, data):
        if self.heading is not None:
            self.heading.append(data)

    def handle_endtag(self, tag):
        if self.heading is not None and tag in {"h2", "h3"}:
            name = " ".join("".join(self.heading).split())
            if tag == "h2":
                self.sector = {
                    "Residential Incentives": "Residential",
                    "Non-Residential Incentives": "Non-residential",
                }.get(name, "")
                self.topic = ""
            else:
                self.topic = TOPICS.get(name, "")
            self.heading = None


def attach(cache: Path, profiles):
    # The page has dynamic request tokens. Pin only the public program index.
    import json

    path = cache / "afdc-utilities.html"
    if path.exists():
        html = path.read_bytes()
    else:
        with urlopen(URL, timeout=45) as response:
            html = response.read(2000000)
    parser = Incentives()
    parser.feed(html.decode("utf8"))
    parser.close()
    digest = sha256(json.dumps(parser.rows, sort_keys=True).encode()).hexdigest()
    if digest != "e1de53b1b9a52cb69536d1c277b77b399e69fe8bcece633e807ff182a55561bd":
        raise ValueError("Review updated AFDC programs")
    if not path.exists():
        path.write_bytes(html)
    for key, code in PROVIDERS.items():
        profiles[key]["charging"] = {"id": code, "topics": parser.rows[code]}
