CREATE TYPE "public"."contactType" AS ENUM('TWITTER', 'DISCORD', 'EMAIL');--> statement-breakpoint
CREATE TYPE "public"."submissionStatus" AS ENUM('PENDING', 'APPROVED', 'DENIED');--> statement-breakpoint
CREATE TABLE "submissions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"tokenHash" text NOT NULL,
	"submittedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
	"status" "submissionStatus" DEFAULT 'PENDING' NOT NULL,
	"message" text NOT NULL,
	"photo" uuid NOT NULL,
	"userName" text,
	"userProfilePic" uuid,
	"userCountry" text,
	"userContactType" "contactType",
	"userContactInfo" text,
	CONSTRAINT "contact_completeness" CHECK (("userContactType" IS NULL) = ("userContactInfo" IS NULL))
);
