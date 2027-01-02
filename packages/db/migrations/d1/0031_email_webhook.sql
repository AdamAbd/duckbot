ALTER TABLE email_settings ADD COLUMN resend_hook TEXT;
CREATE UNIQUE INDEX email_settings_resend_hook_uq ON email_settings(resend_hook);
