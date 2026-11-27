CREATE FUNCTION public.claim_new_guest_steam_payment() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 IF NEW.metadata->>'guestCheckout' = 'true' THEN
  PERFORM pg_advisory_xact_lock(hashtext('email:' || (NEW.metadata->>'contactEmail')));
  INSERT INTO steam_refill_claims(payment_id,user_id,email)
   SELECT NEW.id,e.user_id,e.email FROM email_identities e JOIN users u ON u.id=e.user_id
   WHERE e.email=NEW.metadata->>'contactEmail' AND u.steam_id64 IS NOT NULL AND NOT u.disabled
   ON CONFLICT(payment_id) DO NOTHING;
 END IF;
 RETURN NEW;
END $$;

CREATE FUNCTION public.claim_verified_guest_steam_history() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('email:' || NEW.email));
 INSERT INTO steam_refill_claims(payment_id,user_id,email)
 SELECT p.id,NEW.user_id,NEW.email FROM steam_refill_payments p
 WHERE p.metadata->>'guestCheckout'='true' AND p.metadata->>'contactEmail'=NEW.email
 AND EXISTS(SELECT 1 FROM users WHERE id=NEW.user_id AND steam_id64 IS NOT NULL AND NOT disabled)
 ON CONFLICT(payment_id) DO NOTHING;
 RETURN NEW;
END $$;

SET default_tablespace = '';

SET default_table_access_method = heap;

CREATE TABLE public.audit_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    actor_user_id text,
    action text NOT NULL,
    target_type text NOT NULL,
    target_id text NOT NULL,
    request_id text,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.cart_commands (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    idempotency_key text NOT NULL,
    request_hash text NOT NULL,
    response jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.cart_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    cart_id uuid NOT NULL,
    product_slug text NOT NULL,
    quantity integer NOT NULL,
    recipient jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    product_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL
);

CREATE TABLE public.carts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    version integer DEFAULT 0 NOT NULL
);

CREATE TABLE public.catalog_metadata_items (
    provider text NOT NULL,
    game text NOT NULL,
    locale text NOT NULL,
    market_hash_name text NOT NULL,
    provider_item_id text,
    title text NOT NULL,
    description text,
    category_name text,
    product_type text,
    rarity_name text,
    image_url text,
    tags text[] DEFAULT '{}'::text[] NOT NULL,
    raw jsonb DEFAULT '{}'::jsonb NOT NULL,
    snapshot_id uuid NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.catalog_metadata_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    provider text NOT NULL,
    game text NOT NULL,
    locale text NOT NULL,
    source_url text NOT NULL,
    source_hash text NOT NULL,
    observed_at timestamp with time zone NOT NULL,
    item_count integer NOT NULL,
    filtered_count integer DEFAULT 0 NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.catalog_products (
    id text NOT NULL,
    slug text NOT NULL,
    kind text NOT NULL,
    category text NOT NULL,
    game text,
    product_type text NOT NULL,
    title text NOT NULL,
    description text NOT NULL,
    price_coin_minor bigint NOT NULL CHECK (price_coin_minor BETWEEN 0 AND 999999999999),
    availability text NOT NULL,
    fulfillment_mode text NOT NULL,
    popularity integer NOT NULL,
    image text,
    image_alt text,
    meta text[] NOT NULL,
    keywords text[] NOT NULL,
    details jsonb NOT NULL,
    supplier_provider text,
    supplier_item_id text,
    supplier_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
    supplier_fresh_at timestamp with time zone,
    public_enabled boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    category_id text,
    condition_code text,
    weapon text,
    stattrak boolean DEFAULT false NOT NULL,
    ever_published boolean DEFAULT false NOT NULL,
    CONSTRAINT chips_public_catalog_scope CHECK (((NOT public_enabled) OR ((kind = 'skins'::text) AND (lower(COALESCE(game, ''::text)) = ANY (ARRAY['cs2'::text, 'rust'::text, 'tf2'::text])))))
);

CREATE TABLE public.catalog_sync_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    source text NOT NULL,
    game text NOT NULL,
    status text NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    observed_at timestamp with time zone,
    finished_at timestamp with time zone,
    row_count integer DEFAULT 0 NOT NULL,
    error_code text,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL
);

CREATE TABLE public.commerce_quote_limits (
    key text NOT NULL,
    window_started_at timestamp with time zone DEFAULT now() NOT NULL,
    count integer NOT NULL
);

CREATE TABLE public.commerce_quotes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    purpose text NOT NULL,
    user_id text,
    payload jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_entity_id uuid,
    consumed_at timestamp with time zone
);

CREATE TABLE public.email_identities (
    email text NOT NULL,
    user_id text NOT NULL,
    verified_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.email_verification_challenges (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email text NOT NULL,
    purpose text NOT NULL,
    code_digest text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    attempt_count integer DEFAULT 0 NOT NULL,
    resend_available_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    cancelled_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    target_user_id text,
    target_session_digest text
);

CREATE TABLE public.fulfillment_commands (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    order_line_id uuid NOT NULL,
    provider text NOT NULL,
    command_type text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    idempotency_key text NOT NULL,
    payload_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
    attempt_count integer DEFAULT 0 NOT NULL,
    available_at timestamp with time zone DEFAULT now() NOT NULL,
    locked_at timestamp with time zone,
    finished_at timestamp with time zone,
    last_error_code text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    provider_operation_id uuid DEFAULT gen_random_uuid() NOT NULL,
    lease_token uuid,
    lease_owner text,
    lease_expires_at timestamp with time zone,
    dispatched_at timestamp with time zone,
    request_snapshot_hash text
);

CREATE TABLE public.fulfillment_provider_attempts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    command_id uuid NOT NULL,
    order_id uuid NOT NULL,
    order_line_id uuid NOT NULL,
    provider text NOT NULL,
    operation text NOT NULL,
    status text NOT NULL,
    idempotency_key text NOT NULL,
    provider_order_id text,
    request_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
    response_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
    error_code text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone
);

CREATE TABLE public.guest_payment_contexts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    token_digest text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.idempotency_keys (
    id text NOT NULL,
    scope text NOT NULL,
    request_hash text NOT NULL,
    response_hash text,
    status text NOT NULL,
    locked_at timestamp with time zone,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.notification_attempts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    notification_id uuid NOT NULL,
    channel text NOT NULL,
    status text NOT NULL,
    idempotency_key text NOT NULL,
    request_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
    response_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
    error_code text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone
);

CREATE TABLE public.notification_outbox (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    channel text NOT NULL,
    event_type text NOT NULL,
    entity_id text NOT NULL,
    idempotency_key text NOT NULL,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    attempt_count integer DEFAULT 0 NOT NULL,
    available_at timestamp with time zone DEFAULT now() NOT NULL,
    locked_at timestamp with time zone,
    completed_at timestamp with time zone,
    last_error_code text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.notification_webhook_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    provider text NOT NULL,
    provider_event_id text NOT NULL,
    event_type text NOT NULL,
    status text NOT NULL,
    signature_status text NOT NULL,
    payload_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
    received_at timestamp with time zone DEFAULT now() NOT NULL,
    processed_at timestamp with time zone
);

CREATE TABLE public.order_lines (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    line_index integer NOT NULL,
    product_id text NOT NULL,
    product_slug text NOT NULL,
    kind text NOT NULL,
    title text NOT NULL,
    unit_price_coin_minor bigint NOT NULL CHECK (unit_price_coin_minor BETWEEN 0 AND 999999999999),
    quantity integer DEFAULT 1 NOT NULL,
    recipient_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
    status text DEFAULT 'held'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    bundle_id text,
    commerce_snapshot jsonb,
    CONSTRAINT order_lines_bundle_id_check CHECK (((bundle_id IS NULL) OR (bundle_id = ANY (ARRAY['mono'::text, 'chroma'::text, 'metal'::text]))))
);

CREATE TABLE public.order_public_numbers (
    order_id uuid NOT NULL,
    public_number text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    idempotency_key text NOT NULL,
    request_hash text NOT NULL,
    status text NOT NULL,
    total_coin_minor bigint NOT NULL CHECK (total_coin_minor BETWEEN 0 AND 999999999999),
    recipient_snapshots jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    checkout_quote_id uuid,
    response_snapshot jsonb
);

CREATE TABLE public.payment_provider_attempts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    top_up_payment_id uuid,
    provider text NOT NULL,
    idempotency_key text NOT NULL,
    status text NOT NULL,
    request_hash text NOT NULL,
    request_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
    response_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
    error_code text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    steam_refill_payment_id uuid,
    CONSTRAINT payment_provider_attempts_one_parent_check CHECK (((
CASE
    WHEN (top_up_payment_id IS NULL) THEN 0
    ELSE 1
END +
CASE
    WHEN (steam_refill_payment_id IS NULL) THEN 0
    ELSE 1
END) = 1))
);

CREATE TABLE public.payment_webhook_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    provider text NOT NULL,
    provider_event_id text NOT NULL,
    status text NOT NULL,
    signature_status text NOT NULL,
    payload_snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
    received_at timestamp with time zone DEFAULT now() NOT NULL,
    processed_at timestamp with time zone
);

CREATE TABLE public.pricing_settings (
    id text NOT NULL,
    scope text NOT NULL,
    source text NOT NULL,
    supplier_currency text NOT NULL,
    fiat_currency text NOT NULL,
    supplier_to_fiat_rate_minor bigint NOT NULL CHECK (supplier_to_fiat_rate_minor BETWEEN 0 AND 999999999999),
    coin_rate_numerator integer NOT NULL,
    coin_rate_denominator integer NOT NULL,
    markup_bps integer DEFAULT 0 NOT NULL,
    min_price_coin_minor bigint DEFAULT 100 NOT NULL CHECK (min_price_coin_minor BETWEEN 0 AND 999999999999),
    round_to_coin_minor bigint DEFAULT 100 NOT NULL CHECK (round_to_coin_minor BETWEEN 0 AND 999999999999),
    valid_from timestamp with time zone NOT NULL,
    superseded_at timestamp with time zone,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.steam_auth_attempts (
    state_digest text NOT NULL,
    browser_token_digest text NOT NULL,
    return_to text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    consumed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.steam_openid_assertions (
    response_nonce text NOT NULL,
    steam_id64 text NOT NULL,
    claimed_identifier text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.steam_refill_claims (
    payment_id uuid NOT NULL,
    user_id text NOT NULL,
    email text NOT NULL,
    claimed_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.steam_refill_payments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    idempotency_key text NOT NULL,
    request_hash text NOT NULL,
    provider text NOT NULL,
    status text NOT NULL,
    amount_rub_minor bigint NOT NULL CHECK (amount_rub_minor BETWEEN 0 AND 999999999999),
    fiat_currency text NOT NULL,
    steam_login text NOT NULL,
    provider_session_id text,
    provider_checkout_url text,
    provider_status text,
    order_id uuid,
    expires_at timestamp with time zone DEFAULT (now() + '00:15:00'::interval),
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    fee_rub_minor bigint NOT NULL CHECK (fee_rub_minor BETWEEN 0 AND 999999999999),
    fiat_amount_minor bigint NOT NULL CHECK (fiat_amount_minor BETWEEN 0 AND 999999999999),
    provider_payment_id text
);

CREATE TABLE public.steam_trade_credentials (
    user_id text NOT NULL,
    partner_account_id text NOT NULL,
    key_version text NOT NULL,
    cipher_version text NOT NULL,
    ciphertext text NOT NULL,
    nonce text NOT NULL,
    auth_tag text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.supplier_listings (
    supplier text NOT NULL,
    game text NOT NULL,
    market_hash_name text NOT NULL,
    active boolean DEFAULT true NOT NULL,
    available_quantity integer NOT NULL,
    price_microusd bigint NOT NULL,
    image_url text,
    snapshot jsonb DEFAULT '{}'::jsonb NOT NULL,
    first_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    last_sync_run_id uuid NOT NULL
);

CREATE TABLE public.top_up_payments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    idempotency_key text NOT NULL,
    request_hash text NOT NULL,
    provider text NOT NULL,
    status text NOT NULL,
    coin_amount_minor bigint NOT NULL CHECK (coin_amount_minor BETWEEN 0 AND 999999999999),
    fiat_amount_minor bigint NOT NULL CHECK (fiat_amount_minor BETWEEN 0 AND 999999999999),
    fiat_currency text NOT NULL,
    rate_fiat_minor bigint NOT NULL CHECK (rate_fiat_minor BETWEEN 0 AND 999999999999),
    rate_coin_minor bigint NOT NULL CHECK (rate_coin_minor BETWEEN 0 AND 999999999999),
    provider_session_id text,
    provider_checkout_url text,
    provider_status text,
    expires_at timestamp with time zone DEFAULT (now() + '00:15:00'::interval),
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    provider_payment_id text
);

CREATE TABLE public.user_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    token_digest text NOT NULL,
    rotated_from_session_id uuid,
    idle_expires_at timestamp with time zone NOT NULL,
    absolute_expires_at timestamp with time zone NOT NULL,
    last_seen_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.users (
    id text NOT NULL,
    steam_id64 text,
    display_name text,
    avatar_url text,
    disabled boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.wallet_holds (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    order_id uuid NOT NULL,
    amount_coin_minor bigint NOT NULL CHECK (amount_coin_minor BETWEEN -999999999999 AND 999999999999),
    status text DEFAULT 'active'::text NOT NULL,
    reason text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    released_at timestamp with time zone,
    captured_at timestamp with time zone
);

CREATE TABLE public.wallet_ledger_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    transaction_id uuid NOT NULL,
    user_id text,
    account_key text NOT NULL,
    amount_coin_minor bigint NOT NULL CHECK (amount_coin_minor BETWEEN -999999999999 AND 999999999999),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.wallet_transactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id text NOT NULL,
    idempotency_key text NOT NULL,
    type text NOT NULL,
    status text DEFAULT 'posted'::text NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.audit_events
    ADD CONSTRAINT audit_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.cart_commands
    ADD CONSTRAINT cart_commands_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.cart_items
    ADD CONSTRAINT cart_items_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.carts
    ADD CONSTRAINT carts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.catalog_metadata_items
    ADD CONSTRAINT catalog_metadata_items_pk PRIMARY KEY (provider, game, locale, market_hash_name);

ALTER TABLE ONLY public.catalog_metadata_snapshots
    ADD CONSTRAINT catalog_metadata_snapshots_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.catalog_products
    ADD CONSTRAINT catalog_products_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.catalog_sync_runs
    ADD CONSTRAINT catalog_sync_runs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.commerce_quote_limits
    ADD CONSTRAINT commerce_quote_limits_pkey PRIMARY KEY (key);

ALTER TABLE ONLY public.commerce_quotes
    ADD CONSTRAINT commerce_quotes_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.email_identities
    ADD CONSTRAINT email_identities_pkey PRIMARY KEY (email);

ALTER TABLE ONLY public.email_verification_challenges
    ADD CONSTRAINT email_verification_challenges_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fulfillment_commands
    ADD CONSTRAINT fulfillment_commands_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.fulfillment_provider_attempts
    ADD CONSTRAINT fulfillment_provider_attempts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.guest_payment_contexts
    ADD CONSTRAINT guest_payment_contexts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.guest_payment_contexts
    ADD CONSTRAINT guest_payment_contexts_token_digest_key UNIQUE (token_digest);

ALTER TABLE ONLY public.guest_payment_contexts
    ADD CONSTRAINT guest_payment_contexts_user_id_key UNIQUE (user_id);

ALTER TABLE ONLY public.idempotency_keys
    ADD CONSTRAINT idempotency_keys_scope_id_pk PRIMARY KEY (scope, id);

ALTER TABLE ONLY public.notification_attempts
    ADD CONSTRAINT notification_attempts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.notification_outbox
    ADD CONSTRAINT notification_outbox_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.notification_webhook_events
    ADD CONSTRAINT notification_webhook_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.order_lines
    ADD CONSTRAINT order_lines_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.order_public_numbers
    ADD CONSTRAINT order_public_numbers_pkey PRIMARY KEY (order_id);

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.payment_provider_attempts
    ADD CONSTRAINT payment_provider_attempts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.payment_webhook_events
    ADD CONSTRAINT payment_webhook_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.pricing_settings
    ADD CONSTRAINT pricing_settings_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.steam_auth_attempts
    ADD CONSTRAINT steam_auth_attempts_pkey PRIMARY KEY (state_digest);

ALTER TABLE ONLY public.steam_openid_assertions
    ADD CONSTRAINT steam_openid_assertions_pkey PRIMARY KEY (response_nonce);

ALTER TABLE ONLY public.steam_refill_claims
    ADD CONSTRAINT steam_refill_claims_pkey PRIMARY KEY (payment_id);

ALTER TABLE ONLY public.steam_refill_payments
    ADD CONSTRAINT steam_refill_payments_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.steam_trade_credentials
    ADD CONSTRAINT steam_trade_credentials_pkey PRIMARY KEY (user_id);

ALTER TABLE ONLY public.supplier_listings
    ADD CONSTRAINT supplier_listings_supplier_game_market_hash_name_pk PRIMARY KEY (supplier, game, market_hash_name);

ALTER TABLE ONLY public.top_up_payments
    ADD CONSTRAINT top_up_payments_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.user_sessions
    ADD CONSTRAINT user_sessions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.wallet_holds
    ADD CONSTRAINT wallet_holds_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.wallet_ledger_entries
    ADD CONSTRAINT wallet_ledger_entries_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.wallet_transactions
    ADD CONSTRAINT wallet_transactions_pkey PRIMARY KEY (id);

CREATE INDEX audit_events_actor_idx ON public.audit_events USING btree (actor_user_id, created_at);

CREATE INDEX audit_events_target_idx ON public.audit_events USING btree (target_type, target_id, created_at);

CREATE UNIQUE INDEX cart_commands_user_key_uidx ON public.cart_commands USING btree (user_id, idempotency_key);

CREATE INDEX cart_items_cart_idx ON public.cart_items USING btree (cart_id);

CREATE UNIQUE INDEX cart_items_cart_product_uidx ON public.cart_items USING btree (cart_id, product_slug);

CREATE UNIQUE INDEX carts_user_active_uidx ON public.carts USING btree (user_id, status);

CREATE INDEX carts_user_updated_idx ON public.carts USING btree (user_id, updated_at);

CREATE INDEX catalog_metadata_items_game_market_hash_idx ON public.catalog_metadata_items USING btree (game, market_hash_name);

CREATE INDEX catalog_metadata_items_provider_game_idx ON public.catalog_metadata_items USING btree (provider, game, locale);

CREATE INDEX catalog_metadata_items_updated_at_idx ON public.catalog_metadata_items USING btree (updated_at);

CREATE INDEX catalog_metadata_snapshots_provider_game_idx ON public.catalog_metadata_snapshots USING btree (provider, game, locale, observed_at);

CREATE UNIQUE INDEX catalog_metadata_snapshots_source_uidx ON public.catalog_metadata_snapshots USING btree (provider, game, locale, source_hash);

CREATE INDEX catalog_products_game_idx ON public.catalog_products USING btree (game);

CREATE INDEX catalog_products_kind_public_idx ON public.catalog_products USING btree (kind, public_enabled);

CREATE INDEX catalog_products_product_type_idx ON public.catalog_products USING btree (product_type);

CREATE INDEX catalog_products_public_category_order_idx ON public.catalog_products USING btree (lower(game), COALESCE(category_id, 'other'::text), popularity DESC, created_at DESC, id) INCLUDE (supplier_provider, supplier_item_id) WHERE ((public_enabled = true) AND (kind = 'skins'::text));

CREATE INDEX catalog_products_public_facets_idx ON public.catalog_products USING btree (lower(game), supplier_provider) INCLUDE (game, product_type, supplier_item_id, category_id, weapon, stattrak) WHERE ((public_enabled = true) AND (kind = 'skins'::text));

CREATE INDEX catalog_products_public_offer_lookup_idx ON public.catalog_products USING btree (supplier_provider, supplier_item_id, lower(game)) INCLUDE (id, game, category_id, weapon, price_coin_minor, popularity, created_at) WHERE ((public_enabled = true) AND (kind = 'skins'::text));

CREATE INDEX catalog_products_public_order_idx ON public.catalog_products USING btree (popularity DESC, created_at DESC, id) INCLUDE (game, category_id, supplier_provider, supplier_item_id) WHERE ((public_enabled = true) AND (kind = 'skins'::text));

CREATE INDEX catalog_products_public_weapon_order_idx ON public.catalog_products USING btree (lower(game), lower(weapon), popularity DESC, created_at DESC, id) INCLUDE (game, weapon, category_id, supplier_provider, supplier_item_id, price_coin_minor) WHERE ((public_enabled = true) AND (kind = 'skins'::text));

CREATE UNIQUE INDEX catalog_products_slug_uidx ON public.catalog_products USING btree (slug);

CREATE INDEX catalog_products_supplier_item_idx ON public.catalog_products USING btree (supplier_provider, supplier_item_id);

CREATE INDEX catalog_sync_runs_source_game_idx ON public.catalog_sync_runs USING btree (source, game, started_at);

CREATE INDEX catalog_sync_runs_status_idx ON public.catalog_sync_runs USING btree (status);

CREATE INDEX commerce_quotes_expires_idx ON public.commerce_quotes USING btree (expires_at);

CREATE UNIQUE INDEX email_identities_user_uidx ON public.email_identities USING btree (user_id);

CREATE INDEX email_identities_verified_idx ON public.email_identities USING btree (verified_at);

CREATE INDEX email_verification_challenges_email_idx ON public.email_verification_challenges USING btree (email, created_at);

CREATE INDEX email_verification_challenges_expiry_idx ON public.email_verification_challenges USING btree (expires_at);

CREATE UNIQUE INDEX fulfillment_commands_operation_uidx ON public.fulfillment_commands USING btree (provider_operation_id);

CREATE INDEX fulfillment_commands_order_idx ON public.fulfillment_commands USING btree (order_id);

CREATE UNIQUE INDEX fulfillment_commands_order_line_type_uidx ON public.fulfillment_commands USING btree (order_line_id, command_type);

CREATE UNIQUE INDEX fulfillment_commands_provider_idempotency_uidx ON public.fulfillment_commands USING btree (provider, idempotency_key);

CREATE INDEX fulfillment_commands_status_available_idx ON public.fulfillment_commands USING btree (status, available_at);

CREATE INDEX fulfillment_provider_attempts_command_idx ON public.fulfillment_provider_attempts USING btree (command_id);

CREATE INDEX fulfillment_provider_attempts_order_idx ON public.fulfillment_provider_attempts USING btree (order_id);

CREATE UNIQUE INDEX fulfillment_provider_attempts_provider_idempotency_uidx ON public.fulfillment_provider_attempts USING btree (provider, idempotency_key);

CREATE INDEX fulfillment_provider_attempts_status_idx ON public.fulfillment_provider_attempts USING btree (status);

CREATE INDEX idempotency_keys_status_idx ON public.idempotency_keys USING btree (status);

CREATE UNIQUE INDEX notification_attempts_channel_idempotency_uidx ON public.notification_attempts USING btree (channel, idempotency_key);

CREATE INDEX notification_attempts_notification_idx ON public.notification_attempts USING btree (notification_id);

CREATE INDEX notification_attempts_status_idx ON public.notification_attempts USING btree (status);

CREATE UNIQUE INDEX notification_outbox_channel_idempotency_uidx ON public.notification_outbox USING btree (channel, idempotency_key);

CREATE INDEX notification_outbox_entity_idx ON public.notification_outbox USING btree (entity_id, event_type);

CREATE INDEX notification_outbox_status_available_idx ON public.notification_outbox USING btree (status, available_at);

CREATE UNIQUE INDEX notification_webhook_events_provider_event_uidx ON public.notification_webhook_events USING btree (provider, provider_event_id);

CREATE INDEX notification_webhook_events_status_idx ON public.notification_webhook_events USING btree (status);

CREATE UNIQUE INDEX order_lines_order_line_uidx ON public.order_lines USING btree (order_id, line_index);

CREATE INDEX order_lines_product_idx ON public.order_lines USING btree (product_id);

CREATE INDEX order_lines_status_idx ON public.order_lines USING btree (status);

CREATE UNIQUE INDEX order_public_numbers_value_uidx ON public.order_public_numbers USING btree (public_number);

CREATE UNIQUE INDEX orders_checkout_quote_uidx ON public.orders USING btree (checkout_quote_id);

CREATE INDEX orders_status_idx ON public.orders USING btree (status);

CREATE INDEX orders_user_created_idx ON public.orders USING btree (user_id, created_at);

CREATE UNIQUE INDEX orders_user_idempotency_uidx ON public.orders USING btree (user_id, idempotency_key);

CREATE INDEX payment_provider_attempts_payment_idx ON public.payment_provider_attempts USING btree (top_up_payment_id);

CREATE UNIQUE INDEX payment_provider_attempts_provider_idempotency_uidx ON public.payment_provider_attempts USING btree (provider, idempotency_key);

CREATE INDEX payment_provider_attempts_status_idx ON public.payment_provider_attempts USING btree (status);

CREATE INDEX payment_provider_attempts_steam_refill_payment_idx ON public.payment_provider_attempts USING btree (steam_refill_payment_id);

CREATE UNIQUE INDEX payment_webhook_events_provider_event_uidx ON public.payment_webhook_events USING btree (provider, provider_event_id);

CREATE INDEX payment_webhook_events_status_idx ON public.payment_webhook_events USING btree (status);

CREATE INDEX pricing_settings_scope_active_idx ON public.pricing_settings USING btree (scope, superseded_at, valid_from);

CREATE INDEX pricing_settings_source_idx ON public.pricing_settings USING btree (source);

CREATE INDEX steam_auth_attempts_expiry_idx ON public.steam_auth_attempts USING btree (expires_at);

CREATE INDEX steam_openid_assertions_steam_idx ON public.steam_openid_assertions USING btree (steam_id64);

CREATE INDEX steam_refill_claims_user_idx ON public.steam_refill_claims USING btree (user_id);

CREATE INDEX steam_refill_contact_email_idx ON public.steam_refill_payments USING btree (((metadata ->> 'contactEmail'::text)));

CREATE UNIQUE INDEX steam_refill_payments_provider_payment_uidx ON public.steam_refill_payments USING btree (provider, provider_payment_id);

CREATE INDEX steam_refill_payments_provider_session_idx ON public.steam_refill_payments USING btree (provider, provider_session_id);

CREATE INDEX steam_refill_payments_status_idx ON public.steam_refill_payments USING btree (status);

CREATE INDEX steam_refill_payments_user_created_idx ON public.steam_refill_payments USING btree (user_id, created_at);

CREATE UNIQUE INDEX steam_refill_payments_user_idempotency_uidx ON public.steam_refill_payments USING btree (user_id, idempotency_key);

CREATE INDEX supplier_listings_active_idx ON public.supplier_listings USING btree (supplier, game, active);

CREATE INDEX supplier_listings_last_seen_idx ON public.supplier_listings USING btree (last_seen_at);

CREATE UNIQUE INDEX top_up_payments_provider_payment_uidx ON public.top_up_payments USING btree (provider, provider_payment_id);

CREATE INDEX top_up_payments_provider_session_idx ON public.top_up_payments USING btree (provider, provider_session_id);

CREATE INDEX top_up_payments_status_idx ON public.top_up_payments USING btree (status);

CREATE INDEX top_up_payments_user_created_idx ON public.top_up_payments USING btree (user_id, created_at);

CREATE UNIQUE INDEX top_up_payments_user_idempotency_uidx ON public.top_up_payments USING btree (user_id, idempotency_key);

CREATE INDEX user_sessions_cleanup_idx ON public.user_sessions USING btree (absolute_expires_at);

CREATE UNIQUE INDEX user_sessions_token_digest_uidx ON public.user_sessions USING btree (token_digest);

CREATE INDEX user_sessions_user_active_idx ON public.user_sessions USING btree (user_id, revoked_at);

CREATE INDEX users_disabled_idx ON public.users USING btree (disabled);

CREATE UNIQUE INDEX users_steam_id64_uidx ON public.users USING btree (steam_id64);

CREATE UNIQUE INDEX wallet_holds_order_uidx ON public.wallet_holds USING btree (order_id);

CREATE INDEX wallet_holds_user_status_idx ON public.wallet_holds USING btree (user_id, status);

CREATE INDEX wallet_ledger_entries_account_idx ON public.wallet_ledger_entries USING btree (account_key, created_at);

CREATE INDEX wallet_ledger_entries_transaction_idx ON public.wallet_ledger_entries USING btree (transaction_id);

CREATE INDEX wallet_ledger_entries_user_idx ON public.wallet_ledger_entries USING btree (user_id, created_at);

CREATE INDEX wallet_transactions_user_created_idx ON public.wallet_transactions USING btree (user_id, created_at);

CREATE UNIQUE INDEX wallet_transactions_user_idempotency_uidx ON public.wallet_transactions USING btree (user_id, idempotency_key);

CREATE STATISTICS public.catalog_products_game_visibility_stats ON kind, public_enabled, lower(game) FROM public.catalog_products;

CREATE STATISTICS public.catalog_products_weapon_visibility_stats ON kind, public_enabled, lower(game), lower(weapon) FROM public.catalog_products;

CREATE TRIGGER guest_steam_payment_claim AFTER INSERT ON public.steam_refill_payments FOR EACH ROW EXECUTE FUNCTION public.claim_new_guest_steam_payment();

CREATE TRIGGER verified_email_steam_history AFTER INSERT OR UPDATE ON public.email_identities FOR EACH ROW EXECUTE FUNCTION public.claim_verified_guest_steam_history();

ALTER TABLE ONLY public.catalog_metadata_items
    ADD CONSTRAINT catalog_metadata_items_snapshot_fk FOREIGN KEY (snapshot_id) REFERENCES public.catalog_metadata_snapshots(id);

INSERT INTO public.pricing_settings (id, scope, source, supplier_currency, fiat_currency,
  supplier_to_fiat_rate_minor, coin_rate_numerator, coin_rate_denominator, markup_bps,
  min_price_coin_minor, round_to_coin_minor, valid_from)
VALUES ('pricing-chips-v1','sih-skins','sih','USD','RUB',9500,17,10,2000,1,1,now());
