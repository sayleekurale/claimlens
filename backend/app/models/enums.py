import enum


class UserRole(enum.StrEnum):
    ADMIN = "admin"
    ANALYST = "analyst"
    CUSTOMER = "customer"


class ClaimStatus(enum.StrEnum):
    SUBMITTED = "submitted"
    UNDER_REVIEW = "under_review"
    APPROVED = "approved"
    PARTIALLY_APPROVED = "partially_approved"
    REJECTED = "rejected"
