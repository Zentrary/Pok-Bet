import os
import unittest
from unittest.mock import patch

os.environ["ANGPAO_API_KEY"] = "test-api-key-that-is-long-enough-123456"

from fastapi.testclient import TestClient

from app.main import app


class AngpaoServiceTest(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.headers = {"X-API-Key": os.environ["ANGPAO_API_KEY"]}

    def test_health_is_public(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "ok")

    def test_claim_requires_api_key(self):
        response = self.client.post(
            "/api",
            json={"phone": "0812345678", "voucher_id": "abc123"},
        )
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json()["code"], "UNAUTHORIZED")

    def test_claim_validates_phone_before_calling_upstream(self):
        with patch("app.main.post_claim") as upstream:
            response = self.client.post(
                "/api",
                headers=self.headers,
                json={"phone": "123", "voucher_id": "abc123"},
            )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["code"], "INVALID_PHONE")
        upstream.assert_not_called()

    def test_verified_success_returns_amount(self):
        with patch(
            "app.main.post_claim",
            return_value=(200, {"status": {"code": "SUCCESS"}, "data": {"amount": "25.50"}}),
        ):
            response = self.client.post(
                "/api",
                headers=self.headers,
                json={"phone": "0812345678", "voucher_id": "abc123"},
            )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["code"], "SUCCESS")
        self.assertEqual(response.json()["data"]["amount"], "25.50")

    def test_transport_failure_is_ambiguous(self):
        with patch("app.main.post_claim", side_effect=TimeoutError("timeout")):
            response = self.client.post(
                "/api",
                headers=self.headers,
                json={"phone": "0812345678", "voucher_id": "abc123"},
            )
        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json()["code"], "CLAIM_OUTCOME_UNKNOWN")


if __name__ == "__main__":
    unittest.main()