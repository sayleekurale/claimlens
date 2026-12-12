import enum


class UserRole(enum.StrEnum):
    ADMIN = "admin"
    ANALYST = "analyst"
    CUSTOMER = "customer"
    # Read-only: analytics and the policy assistant, nothing that changes data (the public demo).
    VIEWER = "viewer"


class ClaimStatus(enum.StrEnum):
    SUBMITTED = "submitted"
    UNDER_REVIEW = "under_review"
    APPROVED = "approved"
    PARTIALLY_APPROVED = "partially_approved"
    REJECTED = "rejected"
