import { sql } from 'drizzle-orm';
import { check, customType, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
	dataType() {
		return 'bytea';
	}
});

export const submissionStatusEnum = pgEnum('submissionStatus', [
	'PENDING',
	'APPROVED',
	'DENIED',
	'WITHDRAWN'
]);

export const contactTypeEnum = pgEnum('contactType', ['TWITTER', 'DISCORD', 'EMAIL']);

export const assetsTable = pgTable('assets', {
	id: uuid()
		.primaryKey()
		.default(sql`uuidv7()`),
	mimeType: text().notNull(),
	data: bytea().notNull(),
	createdAt: timestamp({ withTimezone: true }).notNull().defaultNow()
});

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
		photo: uuid()
			.notNull()
			.references(() => assetsTable.id, { onDelete: 'restrict' }), // UUID of asset
		// User data
		userName: text(),
		userProfilePic: uuid().references(() => assetsTable.id, { onDelete: 'restrict' }), // UUID of asset
		userCountry: text(),
		userContactType: contactTypeEnum(),
		userContactInfo: text()
	},
	() => [
		check('contact_completeness', sql`("userContactType" IS NULL) = ("userContactInfo" IS NULL)`)
	]
);
