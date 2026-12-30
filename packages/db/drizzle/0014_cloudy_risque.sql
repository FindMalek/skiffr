ALTER TABLE "field_event" ADD COLUMN "fill_id" uuid;--> statement-breakpoint
ALTER TABLE "field_event" ADD COLUMN "field_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "field_event_fill_field_idx" ON "field_event" USING btree ("user_id","fill_id","field_id");