"""
real_hood_model.py -- a neighbourhood-level model trained and tested on the Amanah's real published data.

Input (local, not in the repo): data/real/open-data/
  940-reports-YYYY-qN.csv          Amanah 940 reports, national open data platform (7 quarters, Jan 2025 - Sep 2026)
  excavation-permits-*.csv          Amanah excavation permits, national open data platform (Jan 2025 - Jun 2026)

What it does
  1. Builds a neighbourhood x quarter panel of road reports (main category "الطرق والأرصفة"), all reports
     and excavation permits. 2026 Q3 is published incomplete, so it is never a training or test target.
  2. Trains a gradient boosting model (Poisson loss) to predict next-quarter road reports per neighbourhood
     using only earlier quarters, and tests it on 2026 Q1 and 2026 Q2, each time trained on the quarters before.
     Baselines: "same as last quarter" and "average of past quarters".
  3. Compares the existing (simulation-trained) model's neighbourhood risk with real road reports per km.
  4. Relates excavation permits to road reports, including the 2026 excavation-related report types.
  5. Writes data/real/hood_results.json, which the page reads (inlined).
"""
import glob, json, os, re, sys
import numpy as np
import pandas as pd
from scipy.stats import spearmanr
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.inspection import permutation_importance

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "real", "open-data")
Q = ["2025-q1", "2025-q2", "2025-q3", "2025-q4", "2026-q1", "2026-q2", "2026-q3"]
FULL = Q[:6]                      # 2026-q3 is incomplete
BAD = {"", "-", "0", "خارج حدود الاحياء", "nan"}


def norm(s):
    s = str(s or "").strip()
    s = re.sub(r"^(حي|بلدة|قرية)\s+", "", s)
    s = s.translate(str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ة": "ه", "ى": "ي"}))
    s = re.sub(r"\bالال", "ال", s)
    return re.sub(r"\s+", " ", s).strip()


def muni(s):
    s = re.sub(r"^بلدية\s*", "", str(s or "")).strip()
    return {"جواثى": "جواثا"}.get(s, s)


def quarter_of(d):
    d = str(d).strip()
    d = pd.to_datetime(d, dayfirst=not re.match(r"^\d{4}-", d), errors="coerce")
    return None if pd.isna(d) else f"{d.year}-q{(d.month - 1) // 3 + 1}"


def load_reports():
    rows = []
    for q in Q:
        df = pd.read_csv(os.path.join(RAW, f"940-reports-{q}.csv"), encoding="utf-8-sig", dtype=str)
        df.columns = [c.strip() for c in df.columns]
        spec = df["التصنيف التخصصي"].fillna("") if "التصنيف التخصصي" in df else pd.Series([""] * len(df))
        rows.append(pd.DataFrame({
            "q": q, "m": df["البلدية الفرعية"].map(muni), "h": df["الحي"].map(norm),
            "raw": df["الحي"].fillna("").str.strip().str.replace(r"^حي\s+", "", regex=True),
            "road": df["التصنيف الرئيسي"].fillna("").str.contains("الطرق").astype(int),
            "excrep": spec.str.contains("حفري").astype(int)}))
    r = pd.concat(rows)
    return r[~r.h.isin(BAD) & ~r.m.isin(BAD) & ~r.h.str.match(r"^[A-Za-z]")]


def load_excavation():
    out = []
    for f in glob.glob(os.path.join(RAW, "excavation-permits-*.csv")):
        df = pd.read_csv(f, encoding="utf-8-sig", dtype=str)
        df.columns = [c.strip() for c in df.columns]
        start = [c for c in df.columns if "بداية" in c][0]
        for _, r in df.iterrows():
            q = quarter_of(r[start]); hoods = [norm(x) for x in str(r["الحي"]).split(",")]
            hoods = [h for h in hoods if h not in BAD]; m = muni(str(r["البلدية"]).split(",")[0])
            L = pd.to_numeric(r.get("طول الحفر"), errors="coerce"); L = 0 if pd.isna(L) else float(L)
            for h in hoods:
                out.append({"q": q, "m": m, "h": h, "exc": 1 / len(hoods), "exc_m": L / len(hoods)})
    return pd.DataFrame(out)


def main():
    rep, exc = load_reports(), load_excavation()
    key = ["m", "h"]
    disp = rep.groupby("h").raw.agg(lambda s: s.value_counts().index[0]).to_dict()   # most common original spelling
    g = rep.groupby(key + ["q"]).agg(road=("road", "sum"), allr=("road", "size"), excrep=("excrep", "sum")).reset_index()
    e = exc.groupby(key + ["q"]).agg(exc=("exc", "sum"), exc_m=("exc_m", "sum")).reset_index()
    hoods = g.groupby(key).road.sum()
    hoods = hoods[hoods >= 10].index                       # neighbourhoods with at least 10 road reports overall
    idx = pd.MultiIndex.from_tuples([(m, h, q) for (m, h) in hoods for q in Q], names=key + ["q"])
    P = (g.set_index(key + ["q"]).reindex(idx).join(e.set_index(key + ["q"]), how="left").fillna(0).reset_index())
    P["t"] = P.q.map({q: i for i, q in enumerate(Q)})
    P = P.sort_values(key + ["t"])
    grp = P.groupby(key)
    for c in ["road", "allr", "exc", "exc_m"]:
        P[c + "_l1"] = grp[c].shift(1)
    P["road_l2"] = grp["road"].shift(2)
    P["road_mean"] = grp["road"].transform(lambda s: s.shift(1).expanding().mean())
    P["season"] = P.t % 4
    P["m_code"] = P.m.astype("category").cat.codes
    F = ["road_l1", "road_l2", "road_mean", "allr_l1", "exc_l1", "exc_m_l1", "season", "m_code"]
    D = P[P.t >= 1].copy()

    def fit(train):
        mdl = HistGradientBoostingRegressor(loss="poisson", max_iter=300, learning_rate=0.05,
                                            min_samples_leaf=8, random_state=7)
        return mdl.fit(train[F], train.road)

    def topshare(score, actual, frac=0.1):
        k = max(1, int(round(len(score) * frac))); o = np.argsort(-np.asarray(score))[:k]
        return float(np.asarray(actual)[o].sum() / max(1, np.asarray(actual).sum()))

    tests = []
    for tq in ["2026-q1", "2026-q2"]:
        ti = Q.index(tq); tr, te = D[D.t < ti], D[D.t == ti]
        mdl = fit(tr); pred = mdl.predict(te[F])
        row = {"quarter": tq, "hoods": int(len(te)), "train_rows": int(len(tr))}
        for name, s in [("model", pred), ("last", te.road_l1.fillna(0).values), ("mean", te.road_mean.fillna(0).values)]:
            row[name] = {"rho": round(float(spearmanr(s, te.road).correlation), 3),
                         "top10": round(topshare(s, te.road.values), 3),
                         "mae": round(float(np.mean(np.abs(s - te.road.values))), 2)}
        tests.append(row)
        if tq == "2026-q2":
            pi = permutation_importance(mdl, te[F], te.road, n_repeats=20, random_state=7, scoring="neg_mean_absolute_error")
            imp = sorted(zip(F, pi.importances_mean), key=lambda x: -x[1])

    # forecast 2026 Q3 from everything up to Q2, checked against the incomplete published Q3
    mdl = fit(D[D.t <= Q.index("2026-q2")]); q3 = D[D.t == Q.index("2026-q3")].copy(); q3["pred"] = mdl.predict(q3[F])
    q3_rho = float(spearmanr(q3.pred, q3.road).correlation)
    q3_rho_mean = float(spearmanr(q3.road_mean, q3.road).correlation)
    # the priority list uses the method that tested best (average of past quarters)
    top = q3.sort_values("road_mean", ascending=False).head(10)
    forecast = [{"m": r.m, "h": disp.get(r.h, r.h), "avg": round(float(r.road_mean)), "last": int(r.road_l1)} for r in top.itertuples()]

    # existing simulation-trained model vs real reports, neighbourhood by neighbourhood
    m = open(os.path.join(ROOT, "data", "model_output.js"), encoding="utf-8").read()
    MD = json.loads(m[m.index("{"):m.rindex("}") + 1])
    real_tot = P[P.q.isin(FULL)].groupby("h").road.sum()
    munis_per_name = P.groupby("h").m.nunique()
    pairs = []
    for x in MD["hoods"]:
        n = norm(x["n"])
        if n in real_tot.index and munis_per_name[n] == 1 and x.get("km", 0) >= 1:
            pairs.append((x["n"], x["risk"], float(real_tot[n]) / x["km"], int(real_tot[n])))
    pr = pd.DataFrame(pairs, columns=["n", "risk", "per_km", "road"])
    rho_hood = spearmanr(pr.risk, pr.per_km)
    q = pr.risk >= pr.risk.quantile(.75)
    sim_vs_real = {"n": int(len(pr)), "rho": round(float(rho_hood.correlation), 3), "p": round(float(rho_hood.pvalue), 4),
                   "top_quartile_per_km": round(float(pr[q].per_km.mean()), 1), "rest_per_km": round(float(pr[~q].per_km.mean()), 1)}

    # excavation and road reports
    tot = P[P.q.isin(FULL)].groupby(key).agg(road=("road", "sum"), exc=("exc", "sum"), excrep=("excrep", "sum")).reset_index()
    p26 = P[P.q.isin(["2026-q1", "2026-q2"])].groupby(key).agg(excrep=("excrep", "sum"), exc=("exc", "sum")).reset_index()
    hi = tot.exc >= tot.exc.quantile(.8)
    exc_res = {"hoods": int(len(tot)),
               "rho_exc_road": round(float(spearmanr(tot.exc, tot.road).correlation), 3),
               "rho_exc_excrep_2026": round(float(spearmanr(p26.exc, p26.excrep).correlation), 3),
               "road_per_hood_top20_exc": round(float(tot[hi].road.mean()), 1),
               "road_per_hood_rest": round(float(tot[~hi].road.mean()), 1),
               "top": [{"m": r.m, "h": disp.get(r.h, r.h), "exc": int(round(r.exc)), "road": int(r.road)}
                       for r in tot.sort_values("exc", ascending=False).head(8).itertuples()]}

    lab = {"road_l1": "بلاغات الطرق في الربع السابق", "road_l2": "بلاغات الطرق قبل ربعين", "road_mean": "متوسط بلاغات الطرق السابقة",
           "allr_l1": "كل بلاغات الحي في الربع السابق", "exc_l1": "تصاريح الحفريات في الربع السابق",
           "exc_m_l1": "أطوال الحفر في الربع السابق", "season": "الموسم", "m_code": "البلدية"}
    out = {"src": "بيانات من المنصة الوطنية للبيانات المفتوحة (أمانة الأحساء)", "quarters": Q, "hoods": int(len(hoods)),
           "reports_used": int(P[P.q.isin(FULL)].road.sum()), "tests": tests,
           "importance": [{"f": lab[f], "v": round(float(v), 3)} for f, v in imp],
           "q3_partial_rho": round(q3_rho, 3), "q3_partial_rho_mean": round(q3_rho_mean, 3), "forecast_q3": forecast, "sim_vs_real": sim_vs_real, "excavation": exc_res}
    json.dump(out, open(os.path.join(ROOT, "data", "real", "hood_results.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
