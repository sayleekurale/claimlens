from sqlalchemy.orm import Session

from app.models import ClaimStatus, UserRole

URL = "/api/v1/claims"
STAFF_ONLY_FIELDS = {"is_synthetic", "reviewed_by"}


def claim_payload(policy_id: int, **overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "policy_id": policy_id,
        "type": "medical",
        "amount_claimed": "2500.00",
        "incident_date": "2026-06-01",
    }
    payload.update(overrides)
    return payload


# --- create ---------------------------------------------------------------------------


def test_customer_files_a_claim_on_their_own_policy(
    client, make_user, make_insured_person, make_policy
):
    customer, headers = make_user(UserRole.CUSTOMER)
    policy = make_policy(make_insured_person(user=customer))

    response = client.post(URL, json=claim_payload(policy.id), headers=headers)

    assert response.status_code == 201
    body = response.json()
    assert body["status"] == "submitted"
    assert body["claim_number"].startswith("CLM-")
    assert body["amount_approved"] is None
    assert STAFF_ONLY_FIELDS.isdisjoint(body)


def test_customer_cannot_file_a_claim_on_someone_elses_policy(
    client, make_user, make_insured_person, make_policy
):
    _, headers = make_user(UserRole.CUSTOMER)
    policy = make_policy(make_insured_person())

    response = client.post(URL, json=claim_payload(policy.id), headers=headers)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_reference"


def test_claim_cannot_set_server_controlled_fields(
    client, make_user, make_insured_person, make_policy
):
    customer, headers = make_user(UserRole.CUSTOMER)
    policy = make_policy(make_insured_person(user=customer))

    response = client.post(
        URL, json=claim_payload(policy.id, status="approved", is_synthetic=True), headers=headers
    )

    assert response.status_code == 422


def test_claim_amount_cannot_exceed_policy_coverage(
    client, make_user, make_insured_person, make_policy
):
    _, admin = make_user(UserRole.ADMIN)
    policy = make_policy(make_insured_person())

    response = client.post(
        URL, json=claim_payload(policy.id, amount_claimed="50000.01"), headers=admin
    )

    assert response.status_code == 422


def test_analyst_cannot_file_claims(client, make_user, make_insured_person, make_policy):
    _, analyst = make_user(UserRole.ANALYST)
    policy = make_policy(make_insured_person())

    response = client.post(URL, json=claim_payload(policy.id), headers=analyst)

    assert response.status_code == 403


# --- list -----------------------------------------------------------------------------


def test_customer_lists_only_their_own_claims_without_staff_fields(
    client, make_user, make_insured_person, make_policy, make_claim
):
    customer, headers = make_user(UserRole.CUSTOMER)
    own = make_claim(make_policy(make_insured_person(user=customer)), is_synthetic=True)
    make_claim(make_policy(make_insured_person()))

    response = client.get(URL, headers=headers)

    assert response.status_code == 200
    data = response.json()["data"]
    assert [claim["id"] for claim in data] == [own.id]
    assert STAFF_ONLY_FIELDS.isdisjoint(data[0])


def test_staff_list_filters_by_policy_and_status_and_includes_staff_fields(
    client, make_user, make_insured_person, make_policy, make_claim
):
    _, analyst = make_user(UserRole.ANALYST)
    policy = make_policy(make_insured_person())
    wanted = make_claim(policy, status=ClaimStatus.UNDER_REVIEW, is_synthetic=True)
    make_claim(policy, status=ClaimStatus.SUBMITTED)
    make_claim(make_policy(make_insured_person()), status=ClaimStatus.UNDER_REVIEW)

    response = client.get(
        URL, params={"policy_id": policy.id, "status": "under_review"}, headers=analyst
    )

    assert response.status_code == 200
    data = response.json()["data"]
    assert [claim["id"] for claim in data] == [wanted.id]
    assert data[0]["is_synthetic"] is True
    assert response.json()["pagination"]["total_items"] == 1


# --- get ------------------------------------------------------------------------------


def test_customer_reads_their_own_claim_without_staff_fields(
    client, make_user, make_insured_person, make_policy, make_claim
):
    customer, headers = make_user(UserRole.CUSTOMER)
    claim = make_claim(make_policy(make_insured_person(user=customer)))

    response = client.get(f"{URL}/{claim.id}", headers=headers)

    assert response.status_code == 200
    assert response.json()["claim_number"] == claim.claim_number
    assert STAFF_ONLY_FIELDS.isdisjoint(response.json())


def test_customer_gets_404_for_someone_elses_claim(
    client, make_user, make_insured_person, make_policy, make_claim
):
    _, headers = make_user(UserRole.CUSTOMER)
    claim = make_claim(make_policy(make_insured_person()))

    response = client.get(f"{URL}/{claim.id}", headers=headers)

    assert response.status_code == 404
    assert response.json() == {"error": {"code": "not_found", "message": "Claim not found"}}


def test_analyst_reads_any_claim_with_staff_fields(
    client, make_user, make_insured_person, make_policy, make_claim
):
    _, analyst = make_user(UserRole.ANALYST)
    claim = make_claim(make_policy(make_insured_person()), is_synthetic=True)

    response = client.get(f"{URL}/{claim.id}", headers=analyst)

    assert response.status_code == 200
    assert response.json()["is_synthetic"] is True
    assert response.json()["reviewed_by"] is None


# --- update status --------------------------------------------------------------------


def test_analyst_moves_a_claim_to_under_review_and_is_recorded_as_reviewer(
    client, make_user, make_insured_person, make_policy, make_claim
):
    analyst, headers = make_user(UserRole.ANALYST)
    claim = make_claim(make_policy(make_insured_person()))

    response = client.patch(f"{URL}/{claim.id}", json={"status": "under_review"}, headers=headers)

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "under_review"
    assert body["reviewed_by"] == analyst.id
    assert body["decided_at"] is None


def test_analyst_cannot_record_a_decision(
    client, make_user, make_insured_person, make_policy, make_claim
):
    _, headers = make_user(UserRole.ANALYST)
    claim = make_claim(make_policy(make_insured_person()), status=ClaimStatus.UNDER_REVIEW)

    response = client.patch(
        f"{URL}/{claim.id}",
        json={"status": "approved", "amount_approved": "2500.00"},
        headers=headers,
    )

    assert response.status_code == 403


def test_admin_records_a_partial_approval(
    client, make_user, make_insured_person, make_policy, make_claim
):
    admin, headers = make_user(UserRole.ADMIN)
    claim = make_claim(make_policy(make_insured_person()), status=ClaimStatus.UNDER_REVIEW)

    response = client.patch(
        f"{URL}/{claim.id}",
        json={"status": "partially_approved", "amount_approved": "1000.00"},
        headers=headers,
    )

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "partially_approved"
    assert body["amount_approved"] == "1000.00"
    assert body["reviewed_by"] == admin.id
    assert body["decided_at"] is not None


def test_partial_approval_requires_an_amount_below_the_claimed_amount(
    client, make_user, make_insured_person, make_policy, make_claim
):
    _, headers = make_user(UserRole.ADMIN)
    claim = make_claim(make_policy(make_insured_person()))

    missing = client.patch(
        f"{URL}/{claim.id}", json={"status": "partially_approved"}, headers=headers
    )
    too_high = client.patch(
        f"{URL}/{claim.id}",
        json={"status": "partially_approved", "amount_approved": "2500.00"},
        headers=headers,
    )

    assert missing.status_code == 422
    assert too_high.status_code == 422


def test_customer_cannot_update_claims(
    client, make_user, make_insured_person, make_policy, make_claim
):
    customer, headers = make_user(UserRole.CUSTOMER)
    claim = make_claim(make_policy(make_insured_person(user=customer)))

    response = client.patch(f"{URL}/{claim.id}", json={"status": "under_review"}, headers=headers)

    assert response.status_code == 403


# --- RESTRICT -------------------------------------------------------------------------


def test_a_claim_blocks_deleting_its_policy_with_a_clean_409_and_survives(
    client, db_session: Session, make_user, make_insured_person, make_policy, make_claim
):
    _, admin = make_user(UserRole.ADMIN)
    policy = make_policy(make_insured_person())
    claim = make_claim(policy)

    response = client.delete(f"/api/v1/policies/{policy.id}", headers=admin)

    assert response.status_code == 409
    assert response.json() == {
        "error": {
            "code": "conflict",
            "message": "This change conflicts with related records",
        }
    }
    assert client.get(f"{URL}/{claim.id}", headers=admin).status_code == 200
