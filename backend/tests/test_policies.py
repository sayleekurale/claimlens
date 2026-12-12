from sqlalchemy.orm import Session

from app.models import Policy, UserRole

URL = "/api/v1/policies"


def policy_payload(insured_person_id: int, **overrides: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "insured_person_id": insured_person_id,
        "type": "health",
        "premium": "1200.00",
        "coverage_amount": "50000.00",
        "start_date": "2026-01-01",
        "end_date": "2026-12-31",
    }
    payload.update(overrides)
    return payload


# --- create ---------------------------------------------------------------------------


def test_admin_creates_a_policy_for_any_insured_person(client, make_user, make_insured_person):
    _, admin = make_user(UserRole.ADMIN)
    person = make_insured_person()

    response = client.post(URL, json=policy_payload(person.id, status="active"), headers=admin)

    assert response.status_code == 201
    body = response.json()
    assert body["insured_person_id"] == person.id
    assert body["status"] == "active"
    assert body["policy_number"].startswith("POL-")
    assert body["premium"] == "1200.00"


def test_customer_creates_a_pending_policy_for_their_own_insured_person(
    client, make_user, make_insured_person
):
    customer, headers = make_user(UserRole.CUSTOMER)
    person = make_insured_person(user=customer)

    response = client.post(URL, json=policy_payload(person.id), headers=headers)

    assert response.status_code == 201
    assert response.json()["status"] == "pending"


def test_customer_cannot_create_a_policy_for_someone_elses_insured_person(
    client, make_user, make_insured_person
):
    other, _ = make_user(UserRole.CUSTOMER)
    _, headers = make_user(UserRole.CUSTOMER)
    person = make_insured_person(user=other)

    response = client.post(URL, json=policy_payload(person.id), headers=headers)

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_reference"


def test_customer_cannot_set_the_status_of_a_new_policy(client, make_user, make_insured_person):
    customer, headers = make_user(UserRole.CUSTOMER)
    person = make_insured_person(user=customer)

    response = client.post(URL, json=policy_payload(person.id, status="active"), headers=headers)

    assert response.status_code == 403


def test_analyst_cannot_create_policies(client, make_user, make_insured_person):
    _, analyst = make_user(UserRole.ANALYST)

    response = client.post(URL, json=policy_payload(make_insured_person().id), headers=analyst)

    assert response.status_code == 403
    assert response.json()["error"]["code"] == "forbidden"


def test_policy_end_date_must_follow_start_date(client, make_user, make_insured_person):
    _, admin = make_user(UserRole.ADMIN)
    payload = policy_payload(make_insured_person().id, end_date="2025-12-31")

    response = client.post(URL, json=payload, headers=admin)

    assert response.status_code == 422


# --- list -----------------------------------------------------------------------------


def test_customer_lists_only_their_own_policies(
    client, make_user, make_insured_person, make_policy
):
    customer, headers = make_user(UserRole.CUSTOMER)
    own = make_policy(make_insured_person(user=customer))
    make_policy(make_insured_person())  # someone else's

    response = client.get(URL, headers=headers)

    assert response.status_code == 200
    body = response.json()
    assert [policy["id"] for policy in body["data"]] == [own.id]
    assert body["pagination"]["total_items"] == 1


def test_staff_list_is_paginated_and_filterable_by_status_and_region(
    client, make_user, make_insured_person, make_policy
):
    _, analyst = make_user(UserRole.ANALYST)
    # Regions no real row can have, so the counts hold on a database that already has data.
    north = make_insured_person(region="test-region-north")
    south = make_insured_person(region="test-region-south")
    wanted = [make_policy(north, status="active") for _ in range(3)]
    make_policy(north, status="lapsed")
    make_policy(south, status="active")

    first = client.get(
        URL,
        params={"status": "active", "region": "test-region-north", "page_size": 2},
        headers=analyst,
    )
    second = client.get(
        URL,
        params={"status": "active", "region": "test-region-north", "page_size": 2, "page": 2},
        headers=analyst,
    )

    assert first.status_code == 200
    assert first.json()["pagination"] == {
        "page": 1,
        "page_size": 2,
        "total_items": 3,
        "total_pages": 2,
    }
    ids = [p["id"] for p in first.json()["data"]] + [p["id"] for p in second.json()["data"]]
    assert ids == [policy.id for policy in wanted]


def test_page_size_is_capped(client, make_user):
    _, admin = make_user(UserRole.ADMIN)

    response = client.get(URL, params={"page_size": 1000}, headers=admin)

    assert response.status_code == 422


# --- get ------------------------------------------------------------------------------


def test_customer_reads_their_own_policy(client, make_user, make_insured_person, make_policy):
    customer, headers = make_user(UserRole.CUSTOMER)
    policy = make_policy(make_insured_person(user=customer))

    response = client.get(f"{URL}/{policy.id}", headers=headers)

    assert response.status_code == 200
    assert response.json()["policy_number"] == policy.policy_number


def test_customer_gets_404_for_someone_elses_policy(
    client, make_user, make_insured_person, make_policy
):
    _, headers = make_user(UserRole.CUSTOMER)
    policy = make_policy(make_insured_person())

    response = client.get(f"{URL}/{policy.id}", headers=headers)

    assert response.status_code == 404
    assert response.json() == {"error": {"code": "not_found", "message": "Policy not found"}}


def test_analyst_reads_any_policy(client, make_user, make_insured_person, make_policy):
    _, analyst = make_user(UserRole.ANALYST)
    policy = make_policy(make_insured_person())

    response = client.get(f"{URL}/{policy.id}", headers=analyst)

    assert response.status_code == 200


# --- update ---------------------------------------------------------------------------


def test_analyst_updates_any_policy(client, make_user, make_insured_person, make_policy):
    _, analyst = make_user(UserRole.ANALYST)
    policy = make_policy(make_insured_person())

    response = client.patch(
        f"{URL}/{policy.id}", json={"premium": "1350.50", "status": "lapsed"}, headers=analyst
    )

    assert response.status_code == 200
    assert response.json()["premium"] == "1350.50"
    assert response.json()["status"] == "lapsed"
    assert response.json()["coverage_amount"] == "50000.00"


def test_customer_cannot_update_policies(client, make_user, make_insured_person, make_policy):
    customer, headers = make_user(UserRole.CUSTOMER)
    policy = make_policy(make_insured_person(user=customer))

    response = client.patch(f"{URL}/{policy.id}", json={"premium": "1.00"}, headers=headers)

    assert response.status_code == 403


# --- delete ---------------------------------------------------------------------------


def test_admin_deletes_a_policy_without_claims(
    client, db_session: Session, make_user, make_insured_person, make_policy
):
    _, admin = make_user(UserRole.ADMIN)
    policy = make_policy(make_insured_person())

    response = client.delete(f"{URL}/{policy.id}", headers=admin)

    assert response.status_code == 204
    assert db_session.get(Policy, policy.id) is None


def test_analyst_cannot_delete_policies(client, make_user, make_insured_person, make_policy):
    _, analyst = make_user(UserRole.ANALYST)
    policy = make_policy(make_insured_person())

    response = client.delete(f"{URL}/{policy.id}", headers=analyst)

    assert response.status_code == 403


def test_deleting_a_policy_with_claims_is_a_clean_409(
    client, db_session: Session, make_user, make_insured_person, make_policy, make_claim
):
    _, admin = make_user(UserRole.ADMIN)
    policy = make_policy(make_insured_person())
    make_claim(policy)

    response = client.delete(f"{URL}/{policy.id}", headers=admin)

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "conflict"
    assert "violates" not in response.text  # no raw database message
    assert db_session.get(Policy, policy.id) is not None
