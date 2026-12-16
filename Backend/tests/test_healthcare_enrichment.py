import unittest

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database.connection import Base
from app.models.healthcare_facility import (
    HealthcareFacility,
    HealthcareFacilityFieldSource,
)
from app.services.healthcare_enrichment import (
    ACCEPTED_MATCH_CONFIDENCE,
    apply_cached_supplementary_fields,
    score_bed_live_match,
)


class HealthcareEnrichmentTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(bind=self.engine)
        self.session = sessionmaker(bind=self.engine)()

    def tearDown(self):
        self.session.close()
        self.engine.dispose()

    def test_exact_name_and_nearby_coordinates_can_match(self):
        status, confidence, distance = score_bed_live_match(
            {
                "name": "Kalyani Nursing Home",
                "city": "Kalyani",
                "latitude": 22.9792698,
                "longitude": 88.4372693,
            },
            {
                "name": "Kalyani Nursing Home",
                "city": "Kalyani",
                "lat": 22.97927,
                "lng": 88.43727,
            },
        )

        self.assertEqual(status, "MATCHED")
        self.assertGreaterEqual(confidence, ACCEPTED_MATCH_CONFIDENCE)
        self.assertLess(distance, 0.001)

    def test_similar_names_are_kept_for_review_not_auto_matched(self):
        status, _, _ = score_bed_live_match(
            {
                "name": "Medicare Hospital North",
                "city": "Kolkata",
                "latitude": 22.5700,
                "longitude": 88.3600,
            },
            {
                "name": "Medicare Hospital South",
                "city": "Kolkata",
                "lat": 22.5701,
                "lng": 88.3601,
            },
        )

        self.assertEqual(status, "REVIEW")

    def test_distant_facility_is_not_matched(self):
        status, _, _ = score_bed_live_match(
            {
                "name": "City Hospital",
                "city": "Kolkata",
                "latitude": 22.57,
                "longitude": 88.36,
            },
            {
                "name": "City Hospital",
                "city": "Kolkata",
                "lat": 23.57,
                "lng": 88.36,
            },
        )

        self.assertIsNone(status)

    def test_unverified_source_does_not_replace_osm_value(self):
        facility = HealthcareFacility(
            osm_type="node",
            osm_id="100",
            name="Kalyani Nursing Home",
            latitude=22.9792698,
            longitude=88.4372693,
            phone="+91 12345 67890",
        )
        self.session.add(facility)
        self.session.flush()
        self.session.add(
            HealthcareFacilityFieldSource(
                facility_id=facility.id,
                field_name="phone",
                field_value="9999999999",
                source_name="bed.live",
                source_record_id="bed-live-record",
                verification_status="UNVERIFIED",
                matching_confidence=0.98,
            )
        )
        self.session.commit()

        result = {
            "phone": facility.phone,
            "email": None,
            "address": None,
            "website": None,
            "opening_hours": None,
            "speciality": None,
        }
        apply_cached_supplementary_fields(result, self.session, facility.id)

        self.assertEqual(result["phone"], "+91 12345 67890")

    def test_high_confidence_supplement_is_used_only_for_missing_osm_field(self):
        facility = HealthcareFacility(
            osm_type="node",
            osm_id="101",
            name="Kalyani Nursing Home",
            latitude=22.9792698,
            longitude=88.4372693,
        )
        self.session.add(facility)
        self.session.flush()
        self.session.add(
            HealthcareFacilityFieldSource(
                facility_id=facility.id,
                field_name="phone",
                field_value="+91 333 123 4567",
                source_name="bed.live",
                source_record_id="bed-live-record",
                verification_status="UNVERIFIED",
                matching_confidence=0.98,
            )
        )
        self.session.commit()

        result = {"phone": None}
        apply_cached_supplementary_fields(result, self.session, facility.id)

        self.assertEqual(result["phone"], "+91 333 123 4567")


if __name__ == "__main__":
    unittest.main()
