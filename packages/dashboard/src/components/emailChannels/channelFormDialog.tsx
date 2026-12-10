import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import {
  EmailChannelSummary,
} from "isomorphic-lib/src/emailWarmupTypes";
import {
  EmailProviderType,
  WorkspaceWideEmailProviders,
} from "isomorphic-lib/src/types";
import React, { useEffect, useState } from "react";

interface ProviderFieldDef {
  key: string;
  label: string;
  placeholder?: string;
  secret?: boolean;
  helperText?: string;
}

const PROVIDER_OPTIONS: {
  value: WorkspaceWideEmailProviders;
  label: string;
  fields: ProviderFieldDef[];
}[] = [
  {
    value: EmailProviderType.SendGrid,
    label: "SendGrid",
    fields: [
      {
        key: "apiKey",
        label: "SendGrid API Key",
        placeholder: "SG.xxxxxxxx...",
        secret: true,
      },
      {
        key: "webhookKey",
        label: "Event Webhook Verification Key (optional)",
        secret: true,
      },
    ],
  },
  {
    value: EmailProviderType.PostMark,
    label: "Postmark",
    fields: [
      {
        key: "apiKey",
        label: "Postmark Server API Token",
        secret: true,
      },
      {
        key: "messageStream",
        label: "Message Stream (optional)",
        placeholder: "outbound",
      },
      {
        key: "webhookKey",
        label: "Webhook Auth Header / Key (optional)",
        secret: true,
      },
    ],
  },
  {
    value: EmailProviderType.AmazonSes,
    label: "Amazon SES",
    fields: [
      {
        key: "accessKeyId",
        label: "AWS Access Key ID",
        placeholder: "AKIA...",
      },
      {
        key: "secretAccessKey",
        label: "AWS Secret Access Key",
        secret: true,
      },
      {
        key: "region",
        label: "AWS Region",
        placeholder: "us-east-1",
      },
      {
        key: "endpoint",
        label: "Custom Endpoint (optional)",
        placeholder: "https://email.us-east-1.amazonaws.com",
      },
    ],
  },
  {
    value: EmailProviderType.Resend,
    label: "Resend",
    fields: [
      {
        key: "apiKey",
        label: "Resend API Key",
        placeholder: "re_xxxxxxxx...",
        secret: true,
      },
      {
        key: "webhookKey",
        label: "Webhook Signing Secret (optional)",
        secret: true,
      },
    ],
  },
  {
    value: EmailProviderType.MailChimp,
    label: "Mailchimp Transactional (Mandrill)",
    fields: [
      {
        key: "apiKey",
        label: "Mandrill API Key",
        secret: true,
      },
      {
        key: "webhookKey",
        label: "Webhook Key (optional)",
        secret: true,
      },
    ],
  },
  {
    value: EmailProviderType.Smtp,
    label: "SMTP Server",
    fields: [
      {
        key: "host",
        label: "SMTP Host",
        placeholder: "mailpit or smtp.example.com",
      },
      {
        key: "port",
        label: "SMTP Port",
        placeholder: "587 or 1025",
      },
      {
        key: "username",
        label: "Username (optional)",
      },
      {
        key: "password",
        label: "Password (optional)",
        secret: true,
      },
    ],
  },
];

export interface ChannelFormPayload {
  name: string;
  type: WorkspaceWideEmailProviders;
  config: Record<string, string>;
  setDefault: boolean;
  fromAddress: string;
}

interface ChannelFormDialogProps {
  open: boolean;
  editingChannel: EmailChannelSummary | null;
  submitting: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onSubmit: (payload: ChannelFormPayload) => void;
}

export default function ChannelFormDialog({
  open,
  editingChannel,
  submitting,
  errorMessage,
  onClose,
  onSubmit,
}: ChannelFormDialogProps) {
  const [name, setName] = useState("");
  const [type, setType] = useState<WorkspaceWideEmailProviders>(
    EmailProviderType.SendGrid,
  );
  const [config, setConfig] = useState<Record<string, string>>({});
  const [setDefault, setSetDefault] = useState(false);
  const [fromAddress, setFromAddress] = useState("");

  useEffect(() => {
    if (!open) return;
    if (editingChannel) {
      setName(editingChannel.name);
      setType(editingChannel.type);
      const initialConfig: Record<string, string> = {};
      const providerDef = PROVIDER_OPTIONS.find(
        (p) => p.value === editingChannel.type,
      );
      for (const f of providerDef?.fields ?? []) {
        if (!f.secret && editingChannel.configPreview[f.key]) {
          initialConfig[f.key] = editingChannel.configPreview[f.key] ?? "";
        }
      }
      setConfig(initialConfig);
      setSetDefault(editingChannel.isDefault);
      setFromAddress(editingChannel.fromAddress ?? "");
    } else {
      setName("");
      setType(EmailProviderType.SendGrid);
      setConfig({});
      setSetDefault(false);
      setFromAddress("");
    }
  }, [open, editingChannel]);

  const currentProvider =
    PROVIDER_OPTIONS.find((p) => p.value === type) ?? PROVIDER_OPTIONS[0];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({
      name: name.trim(),
      type,
      config,
      setDefault,
      fromAddress: fromAddress.trim(),
    });
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <form onSubmit={handleSubmit}>
        <DialogTitle>
          <Typography variant="h6" fontWeight={600}>
            {editingChannel
              ? `Edit Outbound Email Channel`
              : "Add Outbound Email Channel"}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Configure multiple accounts of SendGrid, Postmark, Amazon SES,
            Resend, Mailchimp, or SMTP inside this workspace—each with its own
            credentials and IP warming schedule.
          </Typography>
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.2} sx={{ pt: 0.5 }}>
            {errorMessage && <Alert severity="error">{errorMessage}</Alert>}

            <TextField
              required
              fullWidth
              label="Channel / Account Name"
              placeholder="e.g., SendGrid Transactional IP-1, SendGrid Marketing IP-2"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />

            <FormControl fullWidth disabled={Boolean(editingChannel)}>
              <InputLabel id="provider-type-label">Email Service Provider</InputLabel>
              <Select
                labelId="provider-type-label"
                label="Email Service Provider"
                value={type}
                onChange={(e) => {
                  setType(e.target.value as WorkspaceWideEmailProviders);
                  setConfig({});
                }}
              >
                {PROVIDER_OPTIONS.map((opt) => (
                  <MenuItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            {(currentProvider?.fields ?? []).map((field) => {
              const savedPreview = editingChannel?.configPreview[field.key];
              return (
                <TextField
                  key={field.key}
                  fullWidth
                  type={field.secret ? "password" : "text"}
                  label={field.label}
                  placeholder={
                    field.secret && savedPreview
                      ? `Saved (${savedPreview}) — leave blank to keep`
                      : field.placeholder
                  }
                  helperText={
                    field.secret && savedPreview
                      ? `Current value saved (${savedPreview}). Leave blank to keep existing credential.`
                      : field.helperText
                  }
                  value={config[field.key] ?? ""}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      [field.key]: e.target.value,
                    }))
                  }
                />
              );
            })}

            <FormControlLabel
              control={
                <Switch
                  checked={setDefault}
                  onChange={(e) => setSetDefault(e.target.checked)}
                />
              }
              label="Set as workspace default outbound email channel"
            />

            {setDefault && (
              <TextField
                fullWidth
                label='Default "From" Address (optional)'
                placeholder="notifications@yourdomain.com"
                value={fromAddress}
                onChange={(e) => setFromAddress(e.target.value)}
              />
            )}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            disabled={submitting || !name.trim()}
          >
            {submitting
              ? "Saving..."
              : editingChannel
                ? "Save Changes"
                : "Create Channel"}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
