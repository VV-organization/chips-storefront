import { pgTable, index, uuid, text, jsonb, timestamp, uniqueIndex, integer, check, bigint, boolean, unique, primaryKey, foreignKey } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"



export const auditEvents = pgTable("audit_events", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	actorUserId: text("actor_user_id"),
	action: text().notNull(),
	targetType: text("target_type").notNull(),
	targetId: text("target_id").notNull(),
	requestId: text("request_id"),
	metadata: jsonb().default({}).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("audit_events_actor_idx").using("btree", table.actorUserId.asc().nullsLast().op("text_ops"), table.createdAt.asc().nullsLast().op("text_ops")),
	index("audit_events_target_idx").using("btree", table.targetType.asc().nullsLast().op("timestamptz_ops"), table.targetId.asc().nullsLast().op("text_ops"), table.createdAt.asc().nullsLast().op("text_ops")),
]);

export const cartCommands = pgTable("cart_commands", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: text("user_id").notNull(),
	idempotencyKey: text("idempotency_key").notNull(),
	requestHash: text("request_hash").notNull(),
	response: jsonb().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	uniqueIndex("cart_commands_user_key_uidx").using("btree", table.userId.asc().nullsLast().op("text_ops"), table.idempotencyKey.asc().nullsLast().op("text_ops")),
]);

export const cartItems = pgTable("cart_items", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	cartId: uuid("cart_id").notNull(),
	productSlug: text("product_slug").notNull(),
	quantity: integer().notNull(),
	recipient: jsonb().default({}).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	productSnapshot: jsonb("product_snapshot").default({}).notNull(),
}, (table) => [
	index("cart_items_cart_idx").using("btree", table.cartId.asc().nullsLast().op("uuid_ops")),
	uniqueIndex("cart_items_cart_product_uidx").using("btree", table.cartId.asc().nullsLast().op("text_ops"), table.productSlug.asc().nullsLast().op("text_ops")),
]);

export const carts = pgTable("carts", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: text("user_id").notNull(),
	status: text().default('active').notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	version: integer().default(0).notNull(),
}, (table) => [
	uniqueIndex("carts_user_active_uidx").using("btree", table.userId.asc().nullsLast().op("text_ops"), table.status.asc().nullsLast().op("text_ops")),
	index("carts_user_updated_idx").using("btree", table.userId.asc().nullsLast().op("text_ops"), table.updatedAt.asc().nullsLast().op("text_ops")),
]);

export const catalogProducts = pgTable("catalog_products", {
	id: text().primaryKey().notNull(),
	slug: text().notNull(),
	kind: text().notNull(),
	category: text().notNull(),
	game: text(),
	productType: text("product_type").notNull(),
	title: text().notNull(),
	description: text().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	priceCoinMinor: bigint("price_coin_minor", { mode: "number" }).notNull(),
	availability: text().notNull(),
	fulfillmentMode: text("fulfillment_mode").notNull(),
	popularity: integer().notNull(),
	image: text(),
	imageAlt: text("image_alt"),
	meta: text().array().notNull(),
	keywords: text().array().notNull(),
	details: jsonb().notNull(),
	supplierProvider: text("supplier_provider"),
	supplierItemId: text("supplier_item_id"),
	supplierSnapshot: jsonb("supplier_snapshot").default({}).notNull(),
	supplierFreshAt: timestamp("supplier_fresh_at", { withTimezone: true, mode: 'string' }),
	publicEnabled: boolean("public_enabled").default(true).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	categoryId: text("category_id"),
	conditionCode: text("condition_code"),
	weapon: text(),
	stattrak: boolean().default(false).notNull(),
	everPublished: boolean("ever_published").default(false).notNull(),
}, (table) => [
	index("catalog_products_game_idx").using("btree", table.game.asc().nullsLast().op("text_ops")),
	index("catalog_products_kind_public_idx").using("btree", table.kind.asc().nullsLast().op("text_ops"), table.publicEnabled.asc().nullsLast().op("bool_ops")),
	index("catalog_products_product_type_idx").using("btree", table.productType.asc().nullsLast().op("text_ops")),
	index("catalog_products_public_category_order_idx").using("btree", sql`lower(game)`, sql`COALESCE(category_id, 'other'::text)`, sql`popularity`, sql`created_at`, sql`id`, sql`supplier_provider`, sql`supplier_item_id`).where(sql`((public_enabled = true) AND (kind = 'skins'::text))`),
	index("catalog_products_public_facets_idx").using("btree", sql`lower(game)`, sql`supplier_provider`, sql`game`, sql`product_type`, sql`supplier_item_id`, sql`category_id`, sql`weapon`, sql`stattrak`).where(sql`((public_enabled = true) AND (kind = 'skins'::text))`),
	index("catalog_products_public_offer_lookup_idx").using("btree", sql`supplier_provider`, sql`supplier_item_id`, sql`lower(game)`, sql`id`, sql`game`, sql`category_id`, sql`weapon`, sql`price_coin_minor`, sql`popularity`, sql`created_at`).where(sql`((public_enabled = true) AND (kind = 'skins'::text))`),
	index("catalog_products_public_order_idx").using("btree", table.popularity.desc().nullsFirst().op("int4_ops"), table.createdAt.desc().nullsFirst().op("text_ops"), table.id.asc().nullsLast().op("int4_ops"), table.game.asc().nullsLast().op("timestamptz_ops"), table.categoryId.asc().nullsLast().op("timestamptz_ops"), table.supplierProvider.asc().nullsLast().op("timestamptz_ops"), table.supplierItemId.asc().nullsLast().op("timestamptz_ops")).where(sql`((public_enabled = true) AND (kind = 'skins'::text))`),
	index("catalog_products_public_weapon_order_idx").using("btree", sql`lower(game)`, sql`lower(weapon)`, sql`popularity`, sql`created_at`, sql`id`, sql`game`, sql`weapon`, sql`category_id`, sql`supplier_provider`, sql`supplier_item_id`, sql`price_coin_minor`).where(sql`((public_enabled = true) AND (kind = 'skins'::text))`),
	uniqueIndex("catalog_products_slug_uidx").using("btree", table.slug.asc().nullsLast().op("text_ops")),
	index("catalog_products_supplier_item_idx").using("btree", table.supplierProvider.asc().nullsLast().op("text_ops"), table.supplierItemId.asc().nullsLast().op("text_ops")),
	check("catalog_products_price_coin_minor_check", sql`(price_coin_minor >= 0) AND (price_coin_minor <= '999999999999'::bigint)`),
	check("chips_public_catalog_scope", sql`(NOT public_enabled) OR ((kind = 'skins'::text) AND (lower(COALESCE(game, ''::text)) = ANY (ARRAY['cs2'::text, 'rust'::text, 'tf2'::text])))`),
]);

export const catalogSyncRuns = pgTable("catalog_sync_runs", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	source: text().notNull(),
	game: text().notNull(),
	status: text().notNull(),
	startedAt: timestamp("started_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	observedAt: timestamp("observed_at", { withTimezone: true, mode: 'string' }),
	finishedAt: timestamp("finished_at", { withTimezone: true, mode: 'string' }),
	rowCount: integer("row_count").default(0).notNull(),
	errorCode: text("error_code"),
	metadata: jsonb().default({}).notNull(),
}, (table) => [
	index("catalog_sync_runs_source_game_idx").using("btree", table.source.asc().nullsLast().op("text_ops"), table.game.asc().nullsLast().op("text_ops"), table.startedAt.asc().nullsLast().op("text_ops")),
	index("catalog_sync_runs_status_idx").using("btree", table.status.asc().nullsLast().op("text_ops")),
]);

export const commerceQuoteLimits = pgTable("commerce_quote_limits", {
	key: text().primaryKey().notNull(),
	windowStartedAt: timestamp("window_started_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	count: integer().notNull(),
});

export const commerceQuotes = pgTable("commerce_quotes", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	purpose: text().notNull(),
	userId: text("user_id"),
	payload: jsonb().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'string' }).notNull(),
	consumedEntityId: uuid("consumed_entity_id"),
	consumedAt: timestamp("consumed_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	index("commerce_quotes_expires_idx").using("btree", table.expiresAt.asc().nullsLast().op("timestamptz_ops")),
]);

export const emailVerificationChallenges = pgTable("email_verification_challenges", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	email: text().notNull(),
	purpose: text().notNull(),
	codeDigest: text("code_digest").notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'string' }).notNull(),
	attemptCount: integer("attempt_count").default(0).notNull(),
	resendAvailableAt: timestamp("resend_available_at", { withTimezone: true, mode: 'string' }).notNull(),
	consumedAt: timestamp("consumed_at", { withTimezone: true, mode: 'string' }),
	cancelledAt: timestamp("cancelled_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	targetUserId: text("target_user_id"),
	targetSessionDigest: text("target_session_digest"),
}, (table) => [
	index("email_verification_challenges_email_idx").using("btree", table.email.asc().nullsLast().op("text_ops"), table.createdAt.asc().nullsLast().op("text_ops")),
	index("email_verification_challenges_expiry_idx").using("btree", table.expiresAt.asc().nullsLast().op("timestamptz_ops")),
]);

export const fulfillmentCommands = pgTable("fulfillment_commands", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	orderId: uuid("order_id").notNull(),
	orderLineId: uuid("order_line_id").notNull(),
	provider: text().notNull(),
	commandType: text("command_type").notNull(),
	status: text().default('pending').notNull(),
	idempotencyKey: text("idempotency_key").notNull(),
	payloadSnapshot: jsonb("payload_snapshot").default({}).notNull(),
	attemptCount: integer("attempt_count").default(0).notNull(),
	availableAt: timestamp("available_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	lockedAt: timestamp("locked_at", { withTimezone: true, mode: 'string' }),
	finishedAt: timestamp("finished_at", { withTimezone: true, mode: 'string' }),
	lastErrorCode: text("last_error_code"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	providerOperationId: uuid("provider_operation_id").defaultRandom().notNull(),
	leaseToken: uuid("lease_token"),
	leaseOwner: text("lease_owner"),
	leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true, mode: 'string' }),
	dispatchedAt: timestamp("dispatched_at", { withTimezone: true, mode: 'string' }),
	requestSnapshotHash: text("request_snapshot_hash"),
}, (table) => [
	uniqueIndex("fulfillment_commands_operation_uidx").using("btree", table.providerOperationId.asc().nullsLast().op("uuid_ops")),
	index("fulfillment_commands_order_idx").using("btree", table.orderId.asc().nullsLast().op("uuid_ops")),
	uniqueIndex("fulfillment_commands_order_line_type_uidx").using("btree", table.orderLineId.asc().nullsLast().op("text_ops"), table.commandType.asc().nullsLast().op("uuid_ops")),
	uniqueIndex("fulfillment_commands_provider_idempotency_uidx").using("btree", table.provider.asc().nullsLast().op("text_ops"), table.idempotencyKey.asc().nullsLast().op("text_ops")),
	index("fulfillment_commands_status_available_idx").using("btree", table.status.asc().nullsLast().op("text_ops"), table.availableAt.asc().nullsLast().op("text_ops")),
]);

export const fulfillmentProviderAttempts = pgTable("fulfillment_provider_attempts", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	commandId: uuid("command_id").notNull(),
	orderId: uuid("order_id").notNull(),
	orderLineId: uuid("order_line_id").notNull(),
	provider: text().notNull(),
	operation: text().notNull(),
	status: text().notNull(),
	idempotencyKey: text("idempotency_key").notNull(),
	providerOrderId: text("provider_order_id"),
	requestSnapshot: jsonb("request_snapshot").default({}).notNull(),
	responseSnapshot: jsonb("response_snapshot").default({}).notNull(),
	errorCode: text("error_code"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	finishedAt: timestamp("finished_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	index("fulfillment_provider_attempts_command_idx").using("btree", table.commandId.asc().nullsLast().op("uuid_ops")),
	index("fulfillment_provider_attempts_order_idx").using("btree", table.orderId.asc().nullsLast().op("uuid_ops")),
	uniqueIndex("fulfillment_provider_attempts_provider_idempotency_uidx").using("btree", table.provider.asc().nullsLast().op("text_ops"), table.idempotencyKey.asc().nullsLast().op("text_ops")),
	index("fulfillment_provider_attempts_status_idx").using("btree", table.status.asc().nullsLast().op("text_ops")),
]);

export const guestPaymentContexts = pgTable("guest_payment_contexts", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: text("user_id").notNull(),
	tokenDigest: text("token_digest").notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'string' }).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	unique("guest_payment_contexts_user_id_key").on(table.userId),
	unique("guest_payment_contexts_token_digest_key").on(table.tokenDigest),
]);

export const notificationAttempts = pgTable("notification_attempts", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	notificationId: uuid("notification_id").notNull(),
	channel: text().notNull(),
	status: text().notNull(),
	idempotencyKey: text("idempotency_key").notNull(),
	requestSnapshot: jsonb("request_snapshot").default({}).notNull(),
	responseSnapshot: jsonb("response_snapshot").default({}).notNull(),
	errorCode: text("error_code"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	finishedAt: timestamp("finished_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	uniqueIndex("notification_attempts_channel_idempotency_uidx").using("btree", table.channel.asc().nullsLast().op("text_ops"), table.idempotencyKey.asc().nullsLast().op("text_ops")),
	index("notification_attempts_notification_idx").using("btree", table.notificationId.asc().nullsLast().op("uuid_ops")),
	index("notification_attempts_status_idx").using("btree", table.status.asc().nullsLast().op("text_ops")),
]);

export const notificationOutbox = pgTable("notification_outbox", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	channel: text().notNull(),
	eventType: text("event_type").notNull(),
	entityId: text("entity_id").notNull(),
	idempotencyKey: text("idempotency_key").notNull(),
	payload: jsonb().default({}).notNull(),
	status: text().default('pending').notNull(),
	attemptCount: integer("attempt_count").default(0).notNull(),
	availableAt: timestamp("available_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	lockedAt: timestamp("locked_at", { withTimezone: true, mode: 'string' }),
	completedAt: timestamp("completed_at", { withTimezone: true, mode: 'string' }),
	lastErrorCode: text("last_error_code"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	uniqueIndex("notification_outbox_channel_idempotency_uidx").using("btree", table.channel.asc().nullsLast().op("text_ops"), table.idempotencyKey.asc().nullsLast().op("text_ops")),
	index("notification_outbox_entity_idx").using("btree", table.entityId.asc().nullsLast().op("text_ops"), table.eventType.asc().nullsLast().op("text_ops")),
	index("notification_outbox_status_available_idx").using("btree", table.status.asc().nullsLast().op("text_ops"), table.availableAt.asc().nullsLast().op("text_ops")),
]);

export const notificationWebhookEvents = pgTable("notification_webhook_events", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	provider: text().notNull(),
	providerEventId: text("provider_event_id").notNull(),
	eventType: text("event_type").notNull(),
	status: text().notNull(),
	signatureStatus: text("signature_status").notNull(),
	payloadSnapshot: jsonb("payload_snapshot").default({}).notNull(),
	receivedAt: timestamp("received_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	processedAt: timestamp("processed_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	uniqueIndex("notification_webhook_events_provider_event_uidx").using("btree", table.provider.asc().nullsLast().op("text_ops"), table.providerEventId.asc().nullsLast().op("text_ops")),
	index("notification_webhook_events_status_idx").using("btree", table.status.asc().nullsLast().op("text_ops")),
]);

export const orderLines = pgTable("order_lines", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	orderId: uuid("order_id").notNull(),
	lineIndex: integer("line_index").notNull(),
	productId: text("product_id").notNull(),
	productSlug: text("product_slug").notNull(),
	kind: text().notNull(),
	title: text().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	unitPriceCoinMinor: bigint("unit_price_coin_minor", { mode: "number" }).notNull(),
	quantity: integer().default(1).notNull(),
	recipientSnapshot: jsonb("recipient_snapshot").default({}).notNull(),
	status: text().default('held').notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	bundleId: text("bundle_id"),
	commerceSnapshot: jsonb("commerce_snapshot"),
}, (table) => [
	uniqueIndex("order_lines_order_line_uidx").using("btree", table.orderId.asc().nullsLast().op("uuid_ops"), table.lineIndex.asc().nullsLast().op("int4_ops")),
	index("order_lines_product_idx").using("btree", table.productId.asc().nullsLast().op("text_ops")),
	index("order_lines_status_idx").using("btree", table.status.asc().nullsLast().op("text_ops")),
	check("order_lines_unit_price_coin_minor_check", sql`(unit_price_coin_minor >= 0) AND (unit_price_coin_minor <= '999999999999'::bigint)`),
	check("order_lines_bundle_id_check", sql`(bundle_id IS NULL) OR (bundle_id = ANY (ARRAY['mono'::text, 'chroma'::text, 'metal'::text]))`),
]);

export const orderPublicNumbers = pgTable("order_public_numbers", {
	orderId: uuid("order_id").primaryKey().notNull(),
	publicNumber: text("public_number").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	uniqueIndex("order_public_numbers_value_uidx").using("btree", table.publicNumber.asc().nullsLast().op("text_ops")),
]);

export const orders = pgTable("orders", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: text("user_id").notNull(),
	idempotencyKey: text("idempotency_key").notNull(),
	requestHash: text("request_hash").notNull(),
	status: text().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	totalCoinMinor: bigint("total_coin_minor", { mode: "number" }).notNull(),
	recipientSnapshots: jsonb("recipient_snapshots").default([]).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	checkoutQuoteId: uuid("checkout_quote_id"),
	responseSnapshot: jsonb("response_snapshot"),
}, (table) => [
	uniqueIndex("orders_checkout_quote_uidx").using("btree", table.checkoutQuoteId.asc().nullsLast().op("uuid_ops")),
	index("orders_status_idx").using("btree", table.status.asc().nullsLast().op("text_ops")),
	index("orders_user_created_idx").using("btree", table.userId.asc().nullsLast().op("timestamptz_ops"), table.createdAt.asc().nullsLast().op("text_ops")),
	uniqueIndex("orders_user_idempotency_uidx").using("btree", table.userId.asc().nullsLast().op("text_ops"), table.idempotencyKey.asc().nullsLast().op("text_ops")),
	check("orders_total_coin_minor_check", sql`(total_coin_minor >= 0) AND (total_coin_minor <= '999999999999'::bigint)`),
]);

export const paymentProviderAttempts = pgTable("payment_provider_attempts", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	topUpPaymentId: uuid("top_up_payment_id"),
	provider: text().notNull(),
	idempotencyKey: text("idempotency_key").notNull(),
	status: text().notNull(),
	requestHash: text("request_hash").notNull(),
	requestSnapshot: jsonb("request_snapshot").default({}).notNull(),
	responseSnapshot: jsonb("response_snapshot").default({}).notNull(),
	errorCode: text("error_code"),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	finishedAt: timestamp("finished_at", { withTimezone: true, mode: 'string' }),
	steamRefillPaymentId: uuid("steam_refill_payment_id"),
}, (table) => [
	index("payment_provider_attempts_payment_idx").using("btree", table.topUpPaymentId.asc().nullsLast().op("uuid_ops")),
	uniqueIndex("payment_provider_attempts_provider_idempotency_uidx").using("btree", table.provider.asc().nullsLast().op("text_ops"), table.idempotencyKey.asc().nullsLast().op("text_ops")),
	index("payment_provider_attempts_status_idx").using("btree", table.status.asc().nullsLast().op("text_ops")),
	index("payment_provider_attempts_steam_refill_payment_idx").using("btree", table.steamRefillPaymentId.asc().nullsLast().op("uuid_ops")),
	check("payment_provider_attempts_one_parent_check", sql`(
CASE
    WHEN (top_up_payment_id IS NULL) THEN 0
    ELSE 1
END +
CASE
    WHEN (steam_refill_payment_id IS NULL) THEN 0
    ELSE 1
END) = 1`),
]);

export const paymentWebhookEvents = pgTable("payment_webhook_events", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	provider: text().notNull(),
	providerEventId: text("provider_event_id").notNull(),
	status: text().notNull(),
	signatureStatus: text("signature_status").notNull(),
	payloadSnapshot: jsonb("payload_snapshot").default({}).notNull(),
	receivedAt: timestamp("received_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	processedAt: timestamp("processed_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	uniqueIndex("payment_webhook_events_provider_event_uidx").using("btree", table.provider.asc().nullsLast().op("text_ops"), table.providerEventId.asc().nullsLast().op("text_ops")),
	index("payment_webhook_events_status_idx").using("btree", table.status.asc().nullsLast().op("text_ops")),
]);

export const pricingSettings = pgTable("pricing_settings", {
	id: text().primaryKey().notNull(),
	scope: text().notNull(),
	source: text().notNull(),
	supplierCurrency: text("supplier_currency").notNull(),
	fiatCurrency: text("fiat_currency").notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	supplierToFiatRateMinor: bigint("supplier_to_fiat_rate_minor", { mode: "number" }).notNull(),
	coinRateNumerator: integer("coin_rate_numerator").notNull(),
	coinRateDenominator: integer("coin_rate_denominator").notNull(),
	markupBps: integer("markup_bps").default(0).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	minPriceCoinMinor: bigint("min_price_coin_minor", { mode: "number" }).default(100).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	roundToCoinMinor: bigint("round_to_coin_minor", { mode: "number" }).default(100).notNull(),
	validFrom: timestamp("valid_from", { withTimezone: true, mode: 'string' }).notNull(),
	supersededAt: timestamp("superseded_at", { withTimezone: true, mode: 'string' }),
	metadata: jsonb().default({}).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("pricing_settings_scope_active_idx").using("btree", table.scope.asc().nullsLast().op("text_ops"), table.supersededAt.asc().nullsLast().op("text_ops"), table.validFrom.asc().nullsLast().op("text_ops")),
	index("pricing_settings_source_idx").using("btree", table.source.asc().nullsLast().op("text_ops")),
	check("pricing_settings_supplier_to_fiat_rate_minor_check", sql`(supplier_to_fiat_rate_minor >= 0) AND (supplier_to_fiat_rate_minor <= '999999999999'::bigint)`),
	check("pricing_settings_min_price_coin_minor_check", sql`(min_price_coin_minor >= 0) AND (min_price_coin_minor <= '999999999999'::bigint)`),
	check("pricing_settings_round_to_coin_minor_check", sql`(round_to_coin_minor >= 0) AND (round_to_coin_minor <= '999999999999'::bigint)`),
]);

export const steamAuthAttempts = pgTable("steam_auth_attempts", {
	stateDigest: text("state_digest").primaryKey().notNull(),
	browserTokenDigest: text("browser_token_digest").notNull(),
	returnTo: text("return_to").notNull(),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'string' }).notNull(),
	consumedAt: timestamp("consumed_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("steam_auth_attempts_expiry_idx").using("btree", table.expiresAt.asc().nullsLast().op("timestamptz_ops")),
]);

export const steamOpenidAssertions = pgTable("steam_openid_assertions", {
	responseNonce: text("response_nonce").primaryKey().notNull(),
	steamId64: text("steam_id64").notNull(),
	claimedIdentifier: text("claimed_identifier").notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("steam_openid_assertions_steam_idx").using("btree", table.steamId64.asc().nullsLast().op("text_ops")),
]);

export const steamRefillClaims = pgTable("steam_refill_claims", {
	paymentId: uuid("payment_id").primaryKey().notNull(),
	userId: text("user_id").notNull(),
	email: text().notNull(),
	claimedAt: timestamp("claimed_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("steam_refill_claims_user_idx").using("btree", table.userId.asc().nullsLast().op("text_ops")),
]);

export const steamTradeCredentials = pgTable("steam_trade_credentials", {
	userId: text("user_id").primaryKey().notNull(),
	partnerAccountId: text("partner_account_id").notNull(),
	keyVersion: text("key_version").notNull(),
	cipherVersion: text("cipher_version").notNull(),
	ciphertext: text().notNull(),
	nonce: text().notNull(),
	authTag: text("auth_tag").notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
});

export const topUpPayments = pgTable("top_up_payments", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: text("user_id").notNull(),
	idempotencyKey: text("idempotency_key").notNull(),
	requestHash: text("request_hash").notNull(),
	provider: text().notNull(),
	status: text().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	coinAmountMinor: bigint("coin_amount_minor", { mode: "number" }).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	fiatAmountMinor: bigint("fiat_amount_minor", { mode: "number" }).notNull(),
	fiatCurrency: text("fiat_currency").notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	rateFiatMinor: bigint("rate_fiat_minor", { mode: "number" }).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	rateCoinMinor: bigint("rate_coin_minor", { mode: "number" }).notNull(),
	providerSessionId: text("provider_session_id"),
	providerCheckoutUrl: text("provider_checkout_url"),
	providerStatus: text("provider_status"),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'string' }).default(sql`(now() + '00:15:00'::interval)`),
	metadata: jsonb().default({}).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	providerPaymentId: text("provider_payment_id"),
}, (table) => [
	uniqueIndex("top_up_payments_provider_payment_uidx").using("btree", table.provider.asc().nullsLast().op("text_ops"), table.providerPaymentId.asc().nullsLast().op("text_ops")),
	index("top_up_payments_provider_session_idx").using("btree", table.provider.asc().nullsLast().op("text_ops"), table.providerSessionId.asc().nullsLast().op("text_ops")),
	index("top_up_payments_status_idx").using("btree", table.status.asc().nullsLast().op("text_ops")),
	index("top_up_payments_user_created_idx").using("btree", table.userId.asc().nullsLast().op("text_ops"), table.createdAt.asc().nullsLast().op("timestamptz_ops")),
	uniqueIndex("top_up_payments_user_idempotency_uidx").using("btree", table.userId.asc().nullsLast().op("text_ops"), table.idempotencyKey.asc().nullsLast().op("text_ops")),
	check("top_up_payments_coin_amount_minor_check", sql`(coin_amount_minor >= 0) AND (coin_amount_minor <= '999999999999'::bigint)`),
	check("top_up_payments_fiat_amount_minor_check", sql`(fiat_amount_minor >= 0) AND (fiat_amount_minor <= '999999999999'::bigint)`),
	check("top_up_payments_rate_fiat_minor_check", sql`(rate_fiat_minor >= 0) AND (rate_fiat_minor <= '999999999999'::bigint)`),
	check("top_up_payments_rate_coin_minor_check", sql`(rate_coin_minor >= 0) AND (rate_coin_minor <= '999999999999'::bigint)`),
]);

export const userSessions = pgTable("user_sessions", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: text("user_id").notNull(),
	tokenDigest: text("token_digest").notNull(),
	rotatedFromSessionId: uuid("rotated_from_session_id"),
	idleExpiresAt: timestamp("idle_expires_at", { withTimezone: true, mode: 'string' }).notNull(),
	absoluteExpiresAt: timestamp("absolute_expires_at", { withTimezone: true, mode: 'string' }).notNull(),
	lastSeenAt: timestamp("last_seen_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	revokedAt: timestamp("revoked_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("user_sessions_cleanup_idx").using("btree", table.absoluteExpiresAt.asc().nullsLast().op("timestamptz_ops")),
	uniqueIndex("user_sessions_token_digest_uidx").using("btree", table.tokenDigest.asc().nullsLast().op("text_ops")),
	index("user_sessions_user_active_idx").using("btree", table.userId.asc().nullsLast().op("text_ops"), table.revokedAt.asc().nullsLast().op("timestamptz_ops")),
]);

export const users = pgTable("users", {
	id: text().primaryKey().notNull(),
	steamId64: text("steam_id64"),
	displayName: text("display_name"),
	avatarUrl: text("avatar_url"),
	disabled: boolean().default(false).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("users_disabled_idx").using("btree", table.disabled.asc().nullsLast().op("bool_ops")),
	uniqueIndex("users_steam_id64_uidx").using("btree", table.steamId64.asc().nullsLast().op("text_ops")),
]);

export const walletHolds = pgTable("wallet_holds", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: text("user_id").notNull(),
	orderId: uuid("order_id").notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	amountCoinMinor: bigint("amount_coin_minor", { mode: "number" }).notNull(),
	status: text().default('active').notNull(),
	reason: text().notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	releasedAt: timestamp("released_at", { withTimezone: true, mode: 'string' }),
	capturedAt: timestamp("captured_at", { withTimezone: true, mode: 'string' }),
}, (table) => [
	uniqueIndex("wallet_holds_order_uidx").using("btree", table.orderId.asc().nullsLast().op("uuid_ops")),
	index("wallet_holds_user_status_idx").using("btree", table.userId.asc().nullsLast().op("text_ops"), table.status.asc().nullsLast().op("text_ops")),
	check("wallet_holds_amount_coin_minor_check", sql`(amount_coin_minor >= '-999999999999'::bigint) AND (amount_coin_minor <= '999999999999'::bigint)`),
]);

export const walletLedgerEntries = pgTable("wallet_ledger_entries", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	transactionId: uuid("transaction_id").notNull(),
	userId: text("user_id"),
	accountKey: text("account_key").notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	amountCoinMinor: bigint("amount_coin_minor", { mode: "number" }).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("wallet_ledger_entries_account_idx").using("btree", table.accountKey.asc().nullsLast().op("text_ops"), table.createdAt.asc().nullsLast().op("text_ops")),
	index("wallet_ledger_entries_transaction_idx").using("btree", table.transactionId.asc().nullsLast().op("uuid_ops")),
	index("wallet_ledger_entries_user_idx").using("btree", table.userId.asc().nullsLast().op("text_ops"), table.createdAt.asc().nullsLast().op("text_ops")),
	check("wallet_ledger_entries_amount_coin_minor_check", sql`(amount_coin_minor >= '-999999999999'::bigint) AND (amount_coin_minor <= '999999999999'::bigint)`),
]);

export const walletTransactions = pgTable("wallet_transactions", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: text("user_id").notNull(),
	idempotencyKey: text("idempotency_key").notNull(),
	type: text().notNull(),
	status: text().default('posted').notNull(),
	metadata: jsonb().default({}).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("wallet_transactions_user_created_idx").using("btree", table.userId.asc().nullsLast().op("text_ops"), table.createdAt.asc().nullsLast().op("text_ops")),
	uniqueIndex("wallet_transactions_user_idempotency_uidx").using("btree", table.userId.asc().nullsLast().op("text_ops"), table.idempotencyKey.asc().nullsLast().op("text_ops")),
]);

export const steamRefillPayments = pgTable("steam_refill_payments", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	userId: text("user_id").notNull(),
	idempotencyKey: text("idempotency_key").notNull(),
	requestHash: text("request_hash").notNull(),
	provider: text().notNull(),
	status: text().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	amountRubMinor: bigint("amount_rub_minor", { mode: "number" }).notNull(),
	fiatCurrency: text("fiat_currency").notNull(),
	steamLogin: text("steam_login").notNull(),
	providerSessionId: text("provider_session_id"),
	providerCheckoutUrl: text("provider_checkout_url"),
	providerStatus: text("provider_status"),
	orderId: uuid("order_id"),
	expiresAt: timestamp("expires_at", { withTimezone: true, mode: 'string' }).default(sql`(now() + '00:15:00'::interval)`),
	metadata: jsonb().default({}).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	feeRubMinor: bigint("fee_rub_minor", { mode: "number" }).notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	fiatAmountMinor: bigint("fiat_amount_minor", { mode: "number" }).notNull(),
	providerPaymentId: text("provider_payment_id"),
}, (table) => [
	index("steam_refill_contact_email_idx").using("btree", sql`((metadata ->> 'contactEmail'::text))`),
	uniqueIndex("steam_refill_payments_provider_payment_uidx").using("btree", table.provider.asc().nullsLast().op("text_ops"), table.providerPaymentId.asc().nullsLast().op("text_ops")),
	index("steam_refill_payments_provider_session_idx").using("btree", table.provider.asc().nullsLast().op("text_ops"), table.providerSessionId.asc().nullsLast().op("text_ops")),
	index("steam_refill_payments_status_idx").using("btree", table.status.asc().nullsLast().op("text_ops")),
	index("steam_refill_payments_user_created_idx").using("btree", table.userId.asc().nullsLast().op("text_ops"), table.createdAt.asc().nullsLast().op("text_ops")),
	uniqueIndex("steam_refill_payments_user_idempotency_uidx").using("btree", table.userId.asc().nullsLast().op("text_ops"), table.idempotencyKey.asc().nullsLast().op("text_ops")),
	check("steam_refill_payments_amount_rub_minor_check", sql`(amount_rub_minor >= 0) AND (amount_rub_minor <= '999999999999'::bigint)`),
	check("steam_refill_payments_fee_rub_minor_check", sql`(fee_rub_minor >= 0) AND (fee_rub_minor <= '999999999999'::bigint)`),
	check("steam_refill_payments_fiat_amount_minor_check", sql`(fiat_amount_minor >= 0) AND (fiat_amount_minor <= '999999999999'::bigint)`),
]);

export const emailIdentities = pgTable("email_identities", {
	email: text().primaryKey().notNull(),
	userId: text("user_id").notNull(),
	verifiedAt: timestamp("verified_at", { withTimezone: true, mode: 'string' }).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	uniqueIndex("email_identities_user_uidx").using("btree", table.userId.asc().nullsLast().op("text_ops")),
	index("email_identities_verified_idx").using("btree", table.verifiedAt.asc().nullsLast().op("timestamptz_ops")),
]);

export const catalogMetadataSnapshots = pgTable("catalog_metadata_snapshots", {
	id: uuid().defaultRandom().primaryKey().notNull(),
	provider: text().notNull(),
	game: text().notNull(),
	locale: text().notNull(),
	sourceUrl: text("source_url").notNull(),
	sourceHash: text("source_hash").notNull(),
	observedAt: timestamp("observed_at", { withTimezone: true, mode: 'string' }).notNull(),
	itemCount: integer("item_count").notNull(),
	filteredCount: integer("filtered_count").default(0).notNull(),
	metadata: jsonb().default({}).notNull(),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("catalog_metadata_snapshots_provider_game_idx").using("btree", table.provider.asc().nullsLast().op("text_ops"), table.game.asc().nullsLast().op("text_ops"), table.locale.asc().nullsLast().op("text_ops"), table.observedAt.asc().nullsLast().op("text_ops")),
	uniqueIndex("catalog_metadata_snapshots_source_uidx").using("btree", table.provider.asc().nullsLast().op("text_ops"), table.game.asc().nullsLast().op("text_ops"), table.locale.asc().nullsLast().op("text_ops"), table.sourceHash.asc().nullsLast().op("text_ops")),
]);

export const idempotencyKeys = pgTable("idempotency_keys", {
	id: text().notNull(),
	scope: text().notNull(),
	requestHash: text("request_hash").notNull(),
	responseHash: text("response_hash"),
	status: text().notNull(),
	lockedAt: timestamp("locked_at", { withTimezone: true, mode: 'string' }),
	completedAt: timestamp("completed_at", { withTimezone: true, mode: 'string' }),
	createdAt: timestamp("created_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("idempotency_keys_status_idx").using("btree", table.status.asc().nullsLast().op("text_ops")),
	primaryKey({ columns: [table.id, table.scope], name: "idempotency_keys_scope_id_pk"}),
]);

export const supplierListings = pgTable("supplier_listings", {
	supplier: text().notNull(),
	game: text().notNull(),
	marketHashName: text("market_hash_name").notNull(),
	active: boolean().default(true).notNull(),
	availableQuantity: integer("available_quantity").notNull(),
	// You can use { mode: "bigint" } if numbers are exceeding js number limitations
	priceMicrousd: bigint("price_microusd", { mode: "number" }).notNull(),
	imageUrl: text("image_url"),
	snapshot: jsonb().default({}).notNull(),
	firstSeenAt: timestamp("first_seen_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	lastSeenAt: timestamp("last_seen_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
	lastSyncRunId: uuid("last_sync_run_id").notNull(),
}, (table) => [
	index("supplier_listings_active_idx").using("btree", table.supplier.asc().nullsLast().op("bool_ops"), table.game.asc().nullsLast().op("bool_ops"), table.active.asc().nullsLast().op("bool_ops")),
	index("supplier_listings_last_seen_idx").using("btree", table.lastSeenAt.asc().nullsLast().op("timestamptz_ops")),
	primaryKey({ columns: [table.supplier, table.game, table.marketHashName], name: "supplier_listings_supplier_game_market_hash_name_pk"}),
]);

export const catalogMetadataItems = pgTable("catalog_metadata_items", {
	provider: text().notNull(),
	game: text().notNull(),
	locale: text().notNull(),
	marketHashName: text("market_hash_name").notNull(),
	providerItemId: text("provider_item_id"),
	title: text().notNull(),
	description: text(),
	categoryName: text("category_name"),
	productType: text("product_type"),
	rarityName: text("rarity_name"),
	imageUrl: text("image_url"),
	tags: text().array().default([""]).notNull(),
	raw: jsonb().default({}).notNull(),
	snapshotId: uuid("snapshot_id").notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
}, (table) => [
	index("catalog_metadata_items_game_market_hash_idx").using("btree", table.game.asc().nullsLast().op("text_ops"), table.marketHashName.asc().nullsLast().op("text_ops")),
	index("catalog_metadata_items_provider_game_idx").using("btree", table.provider.asc().nullsLast().op("text_ops"), table.game.asc().nullsLast().op("text_ops"), table.locale.asc().nullsLast().op("text_ops")),
	index("catalog_metadata_items_updated_at_idx").using("btree", table.updatedAt.asc().nullsLast().op("timestamptz_ops")),
	foreignKey({
			columns: [table.snapshotId],
			foreignColumns: [catalogMetadataSnapshots.id],
			name: "catalog_metadata_items_snapshot_fk"
		}),
	primaryKey({ columns: [table.provider, table.game, table.locale, table.marketHashName], name: "catalog_metadata_items_pk"}),
]);

export const userFavorites = pgTable("user_favorites", {
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  ids: text().array().notNull(),
});
