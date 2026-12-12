"""Linear model of annual_charges, refitted from insured_persons on every call."""

import numpy as np
import pandas as pd
import statsmodels.api as sm
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import InsuredPerson
from app.schemas.analytics import ChargesRegression, RegressionCoefficient, SmokerChargeComparison

# A fit needs clearly more rows than terms for its standard errors to mean anything.
MIN_EXTRA_ROWS = 10


class InsufficientDataError(Exception):
    """The current data cannot support the model (too few rows, or a predictor never varies)."""


def load_insured_persons(db: Session) -> pd.DataFrame:
    stmt = select(
        InsuredPerson.age,
        InsuredPerson.bmi,
        InsuredPerson.smoker,
        InsuredPerson.region,
        InsuredPerson.annual_charges,
    )
    return pd.read_sql(stmt, db.connection())


def fit_charges_model(frame: pd.DataFrame) -> tuple[ChargesRegression, SmokerChargeComparison]:
    """OLS of annual_charges on age, bmi, smoker (0/1) and one-hot region.

    Region is encoded with the alphabetically first region as the reference level (left out),
    so region coefficients are differences from it and the design matrix is not collinear.
    """
    df = pd.DataFrame(
        {
            "age": frame["age"].astype(float),
            "bmi": frame["bmi"].astype(float),
            "smoker": frame["smoker"].astype(bool).astype(int),
            "region": frame["region"].astype(str),
            "annual_charges": frame["annual_charges"].astype(float),
        }
    )
    smokers = df.loc[df["smoker"] == 1, "annual_charges"]
    non_smokers = df.loc[df["smoker"] == 0, "annual_charges"]
    if smokers.empty or non_smokers.empty:
        raise InsufficientDataError("The data needs both smokers and non-smokers")

    regions = sorted(df["region"].unique())
    design = pd.DataFrame(
        {
            "intercept": 1.0,
            "age": df["age"],
            "bmi": df["bmi"],
            "smoker": df["smoker"].astype(float),
            **{f"region[{r}]": (df["region"] == r).astype(float) for r in regions[1:]},
        }
    )
    rows, terms = design.shape
    if rows < terms + MIN_EXTRA_ROWS:
        raise InsufficientDataError(
            f"Need at least {terms + MIN_EXTRA_ROWS} insured persons to fit {terms} terms; "
            f"have {rows}"
        )
    if np.linalg.matrix_rank(design.to_numpy()) < terms:
        raise InsufficientDataError("The predictors are collinear in the current data")

    fit = sm.OLS(df["annual_charges"], design).fit()
    regression = ChargesRegression(
        sample_size=rows,
        r_squared=float(fit.rsquared),
        adjusted_r_squared=float(fit.rsquared_adj),
        reference_region=regions[0],
        coefficients=[
            RegressionCoefficient(
                term=term,
                estimate=float(fit.params[term]),
                std_error=float(fit.bse[term]),
                p_value=float(fit.pvalues[term]),
            )
            for term in design.columns
        ],
    )
    descriptive = SmokerChargeComparison(
        smoker_count=len(smokers),
        non_smoker_count=len(non_smokers),
        smoker_mean_annual_charges=float(smokers.mean()),
        non_smoker_mean_annual_charges=float(non_smokers.mean()),
        smoker_to_non_smoker_mean_charges_ratio=float(smokers.mean() / non_smokers.mean()),
    )
    return regression, descriptive
