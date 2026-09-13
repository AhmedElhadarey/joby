CREATE TYPE "public"."claim_status" AS ENUM('KNOWN', 'INFERRED', 'UNKNOWN');--> statement-breakpoint
CREATE TYPE "public"."eligibility" AS ENUM('ELIGIBLE', 'UNCLEAR', 'INELIGIBLE');--> statement-breakpoint
CREATE TYPE "public"."employment_type" AS ENUM('FULL_TIME', 'PART_TIME', 'CONTRACT', 'FREELANCE', 'INTERNSHIP', 'UNKNOWN');--> statement-breakpoint
CREATE TYPE "public"."hard_requirement_kind" AS ENUM('CITIZENSHIP', 'SECURITY_CLEARANCE', 'LOCATION', 'WORK_AUTHORIZATION', 'LANGUAGE', 'YEARS_OF_EXPERIENCE', 'DEGREE', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."interaction_type" AS ENUM('VIEWED', 'SAVED', 'REJECTED', 'APPLIED');--> statement-breakpoint
CREATE TYPE "public"."interview_probability" AS ENUM('VERY_HIGH', 'HIGH', 'MEDIUM', 'LOW');--> statement-breakpoint
CREATE TYPE "public"."opportunity_status" AS ENUM('OPEN', 'EXPIRED', 'FILLED', 'UNKNOWN');--> statement-breakpoint
CREATE TYPE "public"."recommendation" AS ENUM('EXCEPTIONAL_MATCH', 'STRONG_MATCH', 'WORTH_APPLYING', 'STRETCH', 'SKIP');--> statement-breakpoint
CREATE TYPE "public"."rejection_reason" AS ENUM('SALARY', 'INDUSTRY', 'LOCATION', 'COMPANY', 'TECHNOLOGY', 'SENIORITY', 'NOT_INTERESTED', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."remote_scope" AS ENUM('REMOTE_GLOBAL', 'REMOTE_EMEA', 'REMOTE_EU_ONLY', 'REMOTE_US_ONLY', 'REMOTE_SPECIFIC_COUNTRIES', 'REMOTE_UNKNOWN');--> statement-breakpoint
CREATE TYPE "public"."remote_type" AS ENUM('ONSITE', 'HYBRID', 'REMOTE');--> statement-breakpoint
CREATE TYPE "public"."seniority" AS ENUM('INTERN', 'JUNIOR', 'MID', 'SENIOR', 'STAFF', 'PRINCIPAL', 'LEAD', 'MANAGER', 'DIRECTOR', 'UNKNOWN');--> statement-breakpoint
CREATE TYPE "public"."skill_level" AS ENUM('PRIMARY', 'SECONDARY');--> statement-breakpoint
CREATE TYPE "public"."skill_requirement" AS ENUM('REQUIRED', 'PREFERRED');--> statement-breakpoint
CREATE TABLE "ai_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"search_run_id" uuid,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"operation" text NOT NULL,
	"content_hash" text,
	"cache_hit" boolean DEFAULT false NOT NULL,
	"input_tokens" integer,
	"output_tokens" integer,
	"latency_ms" integer,
	"validation_retries" integer DEFAULT 0 NOT NULL,
	"ok" boolean DEFAULT true NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "candidate_preferences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"country" text DEFAULT 'EG' NOT NULL,
	"city" text,
	"timezone" text,
	"desired_roles" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"desired_countries" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"local_jobs_enabled" boolean DEFAULT true NOT NULL,
	"remote_jobs_enabled" boolean DEFAULT true NOT NULL,
	"hybrid_jobs_enabled" boolean DEFAULT true NOT NULL,
	"willing_to_relocate" boolean DEFAULT false NOT NULL,
	"requires_visa_sponsorship" boolean DEFAULT false NOT NULL,
	"employment_types" jsonb DEFAULT '["FULL_TIME"]'::jsonb NOT NULL,
	"min_salary" integer,
	"preferred_salary" integer,
	"salary_currency" text DEFAULT 'USD' NOT NULL,
	"notice_period_days" integer,
	"industries_of_interest" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"industries_to_avoid" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"companies_to_avoid" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"display_threshold" integer DEFAULT 60 NOT NULL,
	"notify_threshold" integer DEFAULT 85 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "candidate_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"cv_id" uuid NOT NULL,
	"full_name" text,
	"name_claim_status" "claim_status" DEFAULT 'UNKNOWN' NOT NULL,
	"summary" text NOT NULL,
	"total_years_experience" real,
	"current_seniority" "seniority" DEFAULT 'UNKNOWN' NOT NULL,
	"current_role" text,
	"location_city" text,
	"location_country" text,
	"leadership_experience" boolean DEFAULT false NOT NULL,
	"management_experience" boolean DEFAULT false NOT NULL,
	"suggested_roles" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"languages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"industries" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"projects" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"achievements" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"strengths" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"weaknesses" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"ats_keywords" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"missing_information" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "candidate_skills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"skill_id" uuid NOT NULL,
	"level" "skill_level" DEFAULT 'SECONDARY' NOT NULL,
	"years_of_experience" real
);
--> statement-breakpoint
CREATE TABLE "certifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"name" text NOT NULL,
	"issuer" text,
	"year" integer
);
--> statement-breakpoint
CREATE TABLE "companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"normalized_name" text NOT NULL,
	"display_name" text NOT NULL,
	"website" text,
	"ats_board_token" text,
	"ats_provider" text,
	"on_watchlist" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cvs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"storage_path" text NOT NULL,
	"original_filename" text NOT NULL,
	"mime_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"extracted_text" text NOT NULL,
	"content_hash" text NOT NULL,
	"is_original" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "education" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"institution" text NOT NULL,
	"degree" text,
	"field_of_study" text,
	"start_year" integer,
	"end_year" integer
);
--> statement-breakpoint
CREATE TABLE "interactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"opportunity_id" uuid NOT NULL,
	"type" "interaction_type" NOT NULL,
	"rejection_reason" "rejection_reason",
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_sources" (
	"id" text PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"attribution_text" text,
	"attribution_url" text,
	"canonical_priority" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "matches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"opportunity_id" uuid NOT NULL,
	"overall_score" real NOT NULL,
	"skills_score" real NOT NULL,
	"experience_score" real NOT NULL,
	"seniority_score" real NOT NULL,
	"domain_score" real NOT NULL,
	"leadership_score" real NOT NULL,
	"location_score" real NOT NULL,
	"career_growth_score" real NOT NULL,
	"recommendation" "recommendation" NOT NULL,
	"interview_probability" "interview_probability" DEFAULT 'MEDIUM' NOT NULL,
	"interview_probability_reason" text,
	"eligibility" "eligibility" DEFAULT 'UNCLEAR' NOT NULL,
	"eligibility_reason" text,
	"excluded_by_hard_requirement" boolean DEFAULT false NOT NULL,
	"requires_relocation" boolean DEFAULT false NOT NULL,
	"strong_matches" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"partial_matches" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"missing_requirements" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"critical_missing_requirements" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"concerns" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"strengths" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"explanation" text NOT NULL,
	"analyzed_content_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "opportunities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"title" text NOT NULL,
	"normalized_title" text NOT NULL,
	"description" text NOT NULL,
	"location_raw" text,
	"city" text,
	"country" text,
	"remote_type" "remote_type" DEFAULT 'ONSITE' NOT NULL,
	"remote_scope" "remote_scope" DEFAULT 'REMOTE_UNKNOWN' NOT NULL,
	"remote_countries" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"employment_type" "employment_type" DEFAULT 'UNKNOWN' NOT NULL,
	"seniority" "seniority" DEFAULT 'UNKNOWN' NOT NULL,
	"minimum_years_experience" real,
	"salary_min" integer,
	"salary_max" integer,
	"salary_currency" text,
	"salary_period" text,
	"visa_sponsorship" boolean,
	"responsibilities" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"benefits" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"canonical_url" text NOT NULL,
	"status" "opportunity_status" DEFAULT 'OPEN' NOT NULL,
	"posted_at" timestamp with time zone,
	"discovered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_verified_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "opportunity_requirements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"opportunity_id" uuid NOT NULL,
	"text" text NOT NULL,
	"kind" "hard_requirement_kind" DEFAULT 'OTHER' NOT NULL,
	"is_hard" boolean DEFAULT false NOT NULL,
	"parameters" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "opportunity_skills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"opportunity_id" uuid NOT NULL,
	"skill_id" uuid NOT NULL,
	"requirement" "skill_requirement" DEFAULT 'REQUIRED' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "postings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"opportunity_id" uuid NOT NULL,
	"source_id" text NOT NULL,
	"external_id" text NOT NULL,
	"source_url" text NOT NULL,
	"raw_title" text NOT NULL,
	"raw_description" text NOT NULL,
	"content_hash" text NOT NULL,
	"posted_at" timestamp with time zone,
	"discovered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "search_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"trigger" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"postings_discovered" integer DEFAULT 0 NOT NULL,
	"opportunities_created" integer DEFAULT 0 NOT NULL,
	"duplicates_merged" integer DEFAULT 0 NOT NULL,
	"filtered_deterministic" integer DEFAULT 0 NOT NULL,
	"filtered_relevance" integer DEFAULT 0 NOT NULL,
	"deeply_analyzed" integer DEFAULT 0 NOT NULL,
	"source_results" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "skills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"normalized" text NOT NULL,
	"display_name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"display_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_experiences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"company_name" text NOT NULL,
	"title" text NOT NULL,
	"seniority" "seniority" DEFAULT 'UNKNOWN' NOT NULL,
	"start_date" text,
	"end_date" text,
	"is_current" boolean DEFAULT false NOT NULL,
	"location" text,
	"bullets" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"technologies" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_search_run_id_search_runs_id_fk" FOREIGN KEY ("search_run_id") REFERENCES "public"."search_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidate_preferences" ADD CONSTRAINT "candidate_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidate_profiles" ADD CONSTRAINT "candidate_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidate_profiles" ADD CONSTRAINT "candidate_profiles_cv_id_cvs_id_fk" FOREIGN KEY ("cv_id") REFERENCES "public"."cvs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidate_skills" ADD CONSTRAINT "candidate_skills_profile_id_candidate_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."candidate_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidate_skills" ADD CONSTRAINT "candidate_skills_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certifications" ADD CONSTRAINT "certifications_profile_id_candidate_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."candidate_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cvs" ADD CONSTRAINT "cvs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "education" ADD CONSTRAINT "education_profile_id_candidate_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."candidate_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interactions" ADD CONSTRAINT "interactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "interactions" ADD CONSTRAINT "interactions_opportunity_id_opportunities_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_profile_id_candidate_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."candidate_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_opportunity_id_opportunities_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity_requirements" ADD CONSTRAINT "opportunity_requirements_opportunity_id_opportunities_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity_skills" ADD CONSTRAINT "opportunity_skills_opportunity_id_opportunities_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opportunity_skills" ADD CONSTRAINT "opportunity_skills_skill_id_skills_id_fk" FOREIGN KEY ("skill_id") REFERENCES "public"."skills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "postings" ADD CONSTRAINT "postings_opportunity_id_opportunities_id_fk" FOREIGN KEY ("opportunity_id") REFERENCES "public"."opportunities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "postings" ADD CONSTRAINT "postings_source_id_job_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."job_sources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_runs" ADD CONSTRAINT "search_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_experiences" ADD CONSTRAINT "work_experiences_profile_id_candidate_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."candidate_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_runs_operation_idx" ON "ai_runs" USING btree ("operation");--> statement-breakpoint
CREATE INDEX "ai_runs_content_hash_idx" ON "ai_runs" USING btree ("content_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "candidate_preferences_user_idx" ON "candidate_preferences" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "candidate_profiles_user_idx" ON "candidate_profiles" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "candidate_profiles_cv_idx" ON "candidate_profiles" USING btree ("cv_id");--> statement-breakpoint
CREATE UNIQUE INDEX "candidate_skills_unique" ON "candidate_skills" USING btree ("profile_id","skill_id");--> statement-breakpoint
CREATE INDEX "candidate_skills_skill_idx" ON "candidate_skills" USING btree ("skill_id");--> statement-breakpoint
CREATE INDEX "certifications_profile_idx" ON "certifications" USING btree ("profile_id");--> statement-breakpoint
CREATE UNIQUE INDEX "companies_normalized_idx" ON "companies" USING btree ("normalized_name");--> statement-breakpoint
CREATE INDEX "cvs_user_idx" ON "cvs" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "education_profile_idx" ON "education" USING btree ("profile_id");--> statement-breakpoint
CREATE INDEX "interactions_user_idx" ON "interactions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "interactions_user_opportunity_type_idx" ON "interactions" USING btree ("user_id","opportunity_id","type");--> statement-breakpoint
CREATE UNIQUE INDEX "matches_profile_opportunity_idx" ON "matches" USING btree ("profile_id","opportunity_id");--> statement-breakpoint
CREATE INDEX "matches_user_score_idx" ON "matches" USING btree ("user_id","overall_score");--> statement-breakpoint
CREATE INDEX "opportunities_company_idx" ON "opportunities" USING btree ("company_id");--> statement-breakpoint
CREATE INDEX "opportunities_status_idx" ON "opportunities" USING btree ("status");--> statement-breakpoint
CREATE INDEX "opportunities_dedup_idx" ON "opportunities" USING btree ("company_id","normalized_title","country");--> statement-breakpoint
CREATE INDEX "opportunity_requirements_opportunity_idx" ON "opportunity_requirements" USING btree ("opportunity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "opportunity_skills_unique" ON "opportunity_skills" USING btree ("opportunity_id","skill_id");--> statement-breakpoint
CREATE INDEX "opportunity_skills_skill_idx" ON "opportunity_skills" USING btree ("skill_id");--> statement-breakpoint
CREATE UNIQUE INDEX "postings_source_external_idx" ON "postings" USING btree ("source_id","external_id");--> statement-breakpoint
CREATE INDEX "postings_opportunity_idx" ON "postings" USING btree ("opportunity_id");--> statement-breakpoint
CREATE INDEX "postings_content_hash_idx" ON "postings" USING btree ("content_hash");--> statement-breakpoint
CREATE INDEX "search_runs_user_idx" ON "search_runs" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "skills_normalized_idx" ON "skills" USING btree ("normalized");--> statement-breakpoint
CREATE INDEX "work_experiences_profile_idx" ON "work_experiences" USING btree ("profile_id");