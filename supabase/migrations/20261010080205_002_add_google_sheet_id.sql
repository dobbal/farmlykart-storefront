/*
# Add google_sheet_id column to stores table

## Overview
Allows each store to optionally link a Google Sheet for bulk product management
(inventory, pricing, discounts, and images). The sheet is published as CSV and
synced via an edge function that upserts products into the products table.

## Changes
1. New column on `stores`: `google_sheet_id` (text, nullable, default '')
   - Stores the Google Sheets ID or the full published CSV URL
   - When empty, the sync feature is disabled for that store

## Security
- No new RLS policies needed — the column rides existing UPDATE policy
*/

ALTER TABLE stores ADD COLUMN IF NOT EXISTS google_sheet_id text DEFAULT '';
