CREATE TABLE "user_favorites" (
	"user_id" text PRIMARY KEY NOT NULL,
	"ids" text[] NOT NULL
);--> statement-breakpoint
ALTER TABLE "user_favorites" ADD CONSTRAINT "user_favorites_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
