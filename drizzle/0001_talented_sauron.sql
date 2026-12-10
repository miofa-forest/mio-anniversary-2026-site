CREATE TABLE "auditLog" (
	"logId" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"timestamp" timestamp with time zone DEFAULT now() NOT NULL,
	"actor" text NOT NULL,
	"eventType" text NOT NULL,
	"eventData" jsonb NOT NULL
);
