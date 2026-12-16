from app.database.connection import Base, engine

from app.models.user import User
from app.models.oauth_account import OAuthAccount
from app.models.email_verification import EmailVerification
from app.models.refresh_session import RefreshSession

# New models
from app.models.lab_report import LabReport
from app.models.lab_parameter import LabParameter
from app.models.healthcare_facility import (
    HealthcareEnrichmentJob,
    HealthcareFacility,
    HealthcareFacilityFieldSource,
    HealthcareProviderSearchCache,
    HealthcareFacilitySource,
)


def create_tables():
    Base.metadata.create_all(bind=engine)