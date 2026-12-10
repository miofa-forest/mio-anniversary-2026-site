import { sql } from 'drizzle-orm';
import { check, jsonb, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const submissionStatusEnum = pgEnum('submissionStatus', ['PENDING', 'APPROVED', 'DENIED']);

export const contactTypeEnum = pgEnum('contactType', ['TWITTER', 'DISCORD', 'EMAIL']);

export const submissionsTable = pgTable(
	'submissions',
	{
		// Submission metadata
		id: uuid()
			.primaryKey()
			.default(sql`uuidv7()`),
		tokenHash: text().notNull(),
		submittedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
		updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
		status: submissionStatusEnum().notNull().default('PENDING'),
		// Submission data
		message: text().notNull(),
		photo: uuid().notNull(), // UUID of asset
		// User data
		userName: text(),
		userProfilePic: uuid(), // UUID of asset
		userCountry: text(),
		userContactType: contactTypeEnum(),
		userContactInfo: text()
	},
	() => [
		check('contact_completeness', sql`("userContactType" IS NULL) = ("userContactInfo" IS NULL)`)
	]
);

export const auditLogTable = pgTable('auditLog', {
	logId: uuid()
		.primaryKey()
		.default(sql`uuidv7()`),
	timestamp: timestamp({ withTimezone: true }).notNull().defaultNow(),
	actor: text().notNull(),
	eventType: text().notNull(),
	eventData: jsonb().notNull()
});
