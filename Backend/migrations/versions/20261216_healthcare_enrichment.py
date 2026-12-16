"""Add healthcare facility enrichment and provenance tables."""

from alembic import op
import sqlalchemy as sa


revision = "20261216_healthcare_enrichment"
down_revision = None
branch_labels = None
depends_on = None


def _table_exists(name: str) -> bool:
    return sa.inspect(op.get_bind()).has_table(name)


def upgrade() -> None:
    if not _table_exists("healthcare_facilities"):
        op.create_table(
            "healthcare_facilities",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("osm_type", sa.String(length=16), nullable=False),
            sa.Column("osm_id", sa.String(length=32), nullable=False),
            sa.Column("name", sa.String(length=255), nullable=True),
            sa.Column("category", sa.String(length=100), nullable=True),
            sa.Column("latitude", sa.Float(), nullable=False),
            sa.Column("longitude", sa.Float(), nullable=False),
            sa.Column("city", sa.String(length=120), nullable=True),
            sa.Column("postcode", sa.String(length=20), nullable=True),
            sa.Column("address", sa.Text(), nullable=True),
            sa.Column("phone", sa.String(length=120), nullable=True),
            sa.Column("email", sa.String(length=255), nullable=True),
            sa.Column("website", sa.String(length=500), nullable=True),
            sa.Column("opening_hours", sa.Text(), nullable=True),
            sa.Column("speciality", sa.Text(), nullable=True),
            sa.Column("last_seen_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("last_enrichment_attempt_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("osm_type", "osm_id", name="uq_healthcare_facility_osm_identity"),
        )
        op.create_index(
            "ix_healthcare_facilities_id",
            "healthcare_facilities",
            ["id"],
            unique=False,
        )

    if not _table_exists("healthcare_facility_sources"):
        op.create_table(
            "healthcare_facility_sources",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("facility_id", sa.Integer(), nullable=False),
            sa.Column("source_name", sa.String(length=80), nullable=False),
            sa.Column("source_record_id", sa.String(length=255), nullable=False),
            sa.Column("source_url", sa.Text(), nullable=True),
            sa.Column("license", sa.Text(), nullable=True),
            sa.Column("match_status", sa.String(length=24), nullable=False),
            sa.Column("matching_confidence", sa.Float(), nullable=True),
            sa.Column("last_checked_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.ForeignKeyConstraint(
                ["facility_id"],
                ["healthcare_facilities.id"],
                ondelete="CASCADE",
            ),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint(
                "facility_id",
                "source_name",
                "source_record_id",
                name="uq_healthcare_facility_source_record",
            ),
        )
        op.create_index(
            "ix_healthcare_facility_sources_id",
            "healthcare_facility_sources",
            ["id"],
            unique=False,
        )
        op.create_index(
            "ix_healthcare_facility_sources_facility_id",
            "healthcare_facility_sources",
            ["facility_id"],
            unique=False,
        )

    if not _table_exists("healthcare_facility_field_sources"):
        op.create_table(
            "healthcare_facility_field_sources",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("facility_id", sa.Integer(), nullable=False),
            sa.Column("field_name", sa.String(length=40), nullable=False),
            sa.Column("field_value", sa.Text(), nullable=True),
            sa.Column("source_name", sa.String(length=80), nullable=False),
            sa.Column("source_record_id", sa.String(length=255), nullable=False),
            sa.Column("source_url", sa.Text(), nullable=True),
            sa.Column("license", sa.Text(), nullable=True),
            sa.Column("verification_status", sa.String(length=24), nullable=False),
            sa.Column("matching_confidence", sa.Float(), nullable=True),
            sa.Column("last_checked_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("last_verified_at", sa.DateTime(timezone=True), nullable=True),
            sa.ForeignKeyConstraint(
                ["facility_id"],
                ["healthcare_facilities.id"],
                ondelete="CASCADE",
            ),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint(
                "facility_id",
                "field_name",
                "source_name",
                "source_record_id",
                name="uq_healthcare_field_source",
            ),
        )
        op.create_index(
            "ix_healthcare_facility_field_sources_id",
            "healthcare_facility_field_sources",
            ["id"],
            unique=False,
        )
        op.create_index(
            "ix_healthcare_facility_field_sources_facility_id",
            "healthcare_facility_field_sources",
            ["facility_id"],
            unique=False,
        )
        op.create_index(
            "ix_healthcare_facility_field_sources_field_name",
            "healthcare_facility_field_sources",
            ["field_name"],
            unique=False,
        )

    if not _table_exists("healthcare_enrichment_jobs"):
        op.create_table(
            "healthcare_enrichment_jobs",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("facility_id", sa.Integer(), nullable=False),
            sa.Column("status", sa.String(length=20), nullable=False),
            sa.Column("attempts", sa.Integer(), nullable=False),
            sa.Column("last_error", sa.Text(), nullable=True),
            sa.Column("available_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.ForeignKeyConstraint(
                ["facility_id"],
                ["healthcare_facilities.id"],
                ondelete="CASCADE",
            ),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint(
                "facility_id",
                name="uq_healthcare_enrichment_job_facility",
            ),
        )
        op.create_index(
            "ix_healthcare_enrichment_jobs_id",
            "healthcare_enrichment_jobs",
            ["id"],
            unique=False,
        )
        op.create_index(
            "ix_healthcare_enrichment_jobs_facility_id",
            "healthcare_enrichment_jobs",
            ["facility_id"],
            unique=False,
        )

    if not _table_exists("healthcare_provider_search_cache"):
        op.create_table(
            "healthcare_provider_search_cache",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("source_name", sa.String(length=80), nullable=False),
            sa.Column("query_key", sa.String(length=255), nullable=False),
            sa.Column("country_code", sa.String(length=2), nullable=False),
            sa.Column("response_json", sa.Text(), nullable=False),
            sa.Column("checked_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint(
                "source_name",
                "query_key",
                "country_code",
                name="uq_healthcare_provider_query",
            ),
        )
        op.create_index(
            "ix_healthcare_provider_search_cache_id",
            "healthcare_provider_search_cache",
            ["id"],
            unique=False,
        )


def downgrade() -> None:
    op.drop_table("healthcare_provider_search_cache")
    op.drop_table("healthcare_enrichment_jobs")
    op.drop_table("healthcare_facility_field_sources")
    op.drop_table("healthcare_facility_sources")
    op.drop_table("healthcare_facilities")
