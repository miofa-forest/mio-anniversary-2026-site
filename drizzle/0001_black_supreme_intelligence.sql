ALTER TYPE "public"."submissionStatus" ADD VALUE 'WITHDRAWN';--> statement-breakpoint
CREATE TABLE "assets" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"mimeType" text NOT NULL,
	"data" "bytea" NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_photo_assets_id_fk" FOREIGN KEY ("photo") REFERENCES "public"."assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_userProfilePic_assets_id_fk" FOREIGN KEY ("userProfilePic") REFERENCES "public"."assets"("id") ON DELETE restrict ON UPDATE no action;