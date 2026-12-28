import { useState, useEffect } from "react";
import {
  generateJwt,
  decodeJwt,
  getClaimTimestamp,
} from "../utils/jwtUtils";
import type { JwtAlgorithm, JwtTemplate } from "../utils/types";
import { GITIGNORE_FILE, TEMPLATES_FILE, type TemplateStore } from "../utils/templateStore";
import { Copy, Check, Sparkles, X } from "lucide-react";

type ShowToast = (message: string, type?: "info" | "success" | "warning" | "error") => void;

// Used when no project store is passed in: templates live only in memory.
const MEMORY_STORE: TemplateStore = {
  load: async () => [],
  save: async () => {},
};

interface CopyButtonProps {
  text: string;
  label: string;
  copied: boolean;
  onCopy: () => void;
}

/** Copy button with a short "Copied" confirmation state. */
const CopyButton = ({ text, label, copied, onCopy }: CopyButtonProps) => (
  <button
    onClick={onCopy}
    disabled={!text}
    title={copied ? "Copied to clipboard" : `Copy ${label.toLowerCase()} to clipboard`}
    className="flex items-center gap-1.5 px-3 py-1 text-xs bg-panel hover:bg-active text-text font-medium border border-border rounded transition-colors disabled:opacity-50"
  >
    {copied ? <Check size={13} className="text-status-success" /> : <Copy size={13} className="text-comment" />}
    <span className={copied ? "text-status-success" : ""}>{copied ? "Copied!" : `Copy ${label}`}</span>
  </button>
);

const secondaryButtonClass =
  "px-3 py-1 text-xs bg-panel hover:bg-active text-text border border-border rounded font-medium transition-colors disabled:opacity-50 whitespace-nowrap";

export interface JwtFakerTabProps {
  templateStore?: TemplateStore;
  showToast?: ShowToast;
  isOpen?: boolean;
  onClose?: () => void;
}

const DEFAULT_HEADER = JSON.stringify({ alg: "HS256", typ: "JWT" }, null, 2);
const DEFAULT_PAYLOAD = JSON.stringify(
  {
    sub: "123456789",
    name: "John Doe",
    email: "john@example.com",
    role: "admin",
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 3600,
  },
  null,
  2
);

export const JwtFakerTab = ({ templateStore = MEMORY_STORE, showToast, isOpen, onClose }: JwtFakerTabProps = {}) => {
  if (isOpen === false) return null;

  const [algorithm, setAlgorithm] = useState<JwtAlgorithm>("HS256");
  const [secret, setSecret] = useState("your-256-bit-secret");
  const [headerJson, setHeaderJson] = useState(DEFAULT_HEADER);
  const [payloadJson, setPayloadJson] = useState(DEFAULT_PAYLOAD);
  const [generatedJwt, setGeneratedJwt] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"editor" | "decoder" | "templates">("editor");
  const [inputTokenToDecode, setInputTokenToDecode] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);

  // Saved templates, stored per project in .voiden/jwt-templates.json
  const [templates, setTemplates] = useState<JwtTemplate[]>([]);
  const [templatesStatus, setTemplatesStatus] = useState<"loading" | "ready" | "error">("loading");
  const [templatesError, setTemplatesError] = useState<string | null>(null);
  const [templateName, setTemplateName] = useState("");
  // The template currently loaded into the generator, so edits can update it.
  const [loadedTemplateId, setLoadedTemplateId] = useState<string | null>(null);

  useEffect(() => {
    let isSubscribed = true;
    templateStore
      .load()
      .then((loaded) => {
        if (!isSubscribed) return;
        setTemplates(loaded);
        setTemplatesStatus("ready");
      })
      .catch((err) => {
        if (!isSubscribed) return;
        // Leave the file untouched: saving stays disabled until it can be read.
        setTemplatesError(err instanceof Error ? err.message : String(err));
        setTemplatesStatus("error");
      });
    return () => {
      isSubscribed = false;
    };
  }, [templateStore]);

  const persistTemplates = (next: JwtTemplate[]) => {
    setTemplates(next);
    templateStore.save(next).catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      showToast?.(`Could not save templates to ${TEMPLATES_FILE}: ${msg}`, "error");
    });
  };
  const canSaveTemplates = templatesStatus === "ready";

  // Re-generate JWT whenever inputs change
  useEffect(() => {
    let isSubscribed = true;
    const generate = async () => {
      try {
        setParseError(null);
        let headerObj = {};
        let payloadObj = {};

        try {
          headerObj = JSON.parse(headerJson);
        } catch {
          setParseError("Invalid JSON in Header");
          return;
        }

        try {
          payloadObj = JSON.parse(payloadJson);
        } catch {
          setParseError("Invalid JSON in Payload");
          return;
        }

        const token = await generateJwt(headerObj, payloadObj, secret, algorithm);
        if (isSubscribed) {
          setGeneratedJwt(token);
        }
      } catch (err) {
        if (isSubscribed) {
          const msg = err instanceof Error ? err.message : String(err);
          setParseError(msg);
        }
      }
    };

    generate();
    return () => {
      isSubscribed = false;
    };
  }, [algorithm, secret, headerJson, payloadJson]);

  const copyToClipboard = async (key: string, text: string, label: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      showToast?.(`${label} copied to clipboard`, "success");
      setTimeout(() => setCopiedKey((current) => (current === key ? null : current)), 2000);
    } catch {
      showToast?.(`Could not copy ${label.toLowerCase()} to clipboard`, "error");
    }
  };

  const handleAddClaim = (claimName: string, value: any) => {
    try {
      const current = JSON.parse(payloadJson || "{}");
      current[claimName] = value;
      setPayloadJson(JSON.stringify(current, null, 2));
    } catch {
      // Ignore parse error
    }
  };

  const loadedTemplate = templates.find((t) => t.id === loadedTemplateId) ?? null;
  const hasTemplateChanges =
    !!loadedTemplate &&
    (loadedTemplate.name !== templateName.trim() ||
      loadedTemplate.algorithm !== algorithm ||
      loadedTemplate.secret !== secret ||
      loadedTemplate.header !== headerJson ||
      loadedTemplate.payload !== payloadJson);

  const handleSaveTemplate = () => {
    if (!canSaveTemplates || !templateName.trim()) return;
    const newTemplate: JwtTemplate = {
      id: Date.now().toString(),
      name: templateName.trim(),
      algorithm,
      secret,
      header: headerJson,
      payload: payloadJson,
    };
    persistTemplates([...templates, newTemplate]);
    // Keep the new template loaded so further edits update it.
    setLoadedTemplateId(newTemplate.id);
    setTemplateName(newTemplate.name);
    showToast?.(`Saved template "${newTemplate.name}"`, "success");
  };

  const handleUpdateTemplate = () => {
    if (!canSaveTemplates || !loadedTemplate || !templateName.trim()) return;
    const updated: JwtTemplate = {
      ...loadedTemplate,
      name: templateName.trim(),
      algorithm,
      secret,
      header: headerJson,
      payload: payloadJson,
    };
    persistTemplates(templates.map((t) => (t.id === updated.id ? updated : t)));
    setTemplateName(updated.name);
    showToast?.(`Updated template "${updated.name}"`, "success");
  };

  const handleDetachTemplate = () => {
    setLoadedTemplateId(null);
    setTemplateName("");
  };

  const handleLoadTemplate = (tpl: JwtTemplate) => {
    setAlgorithm(tpl.algorithm);
    setSecret(tpl.secret);
    setHeaderJson(tpl.header);
    setPayloadJson(tpl.payload);
    setLoadedTemplateId(tpl.id);
    setTemplateName(tpl.name);
    setActiveTab("editor");
    showToast?.(`Loaded template "${tpl.name}"`, "info");
  };

  const handleDeleteTemplate = (id: string) => {
    persistTemplates(templates.filter((t) => t.id !== id));
    if (id === loadedTemplateId) handleDetachTemplate();
  };

  // The decoder starts empty; it only decodes what was pasted or brought in.
  const tokenToDecode = inputTokenToDecode.trim();
  const decoded = tokenToDecode ? decodeJwt(tokenToDecode) : null;
  const decodedHeaderJson = decoded?.isValid ? JSON.stringify(decoded.header, null, 2) : "";
  const decodedPayloadJson = decoded?.isValid ? JSON.stringify(decoded.payload, null, 2) : "";

  return (
    <div className="h-full w-full flex flex-col bg-bg text-text overflow-hidden">
      {/* Header toolbar */}
      <div className="flex-shrink-0 flex items-center justify-between px-4 py-2.5 border-b border-border bg-panel">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-accent" />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-text">JWT Faker</h2>
        </div>

        <div className="flex items-center gap-2">
          {/* Sub-tabs: Generator / Decoder / Templates */}
          <div className="flex items-center bg-bg border border-border rounded p-0.5 text-xs">
            <button
              className={`px-3 py-1 rounded transition-colors ${
                activeTab === "editor"
                  ? "bg-active text-text font-medium shadow-sm"
                  : "text-comment hover:text-text hover:bg-hover/50"
              }`}
              onClick={() => setActiveTab("editor")}
            >
              Generator
            </button>
            <button
              className={`px-3 py-1 rounded transition-colors ${
                activeTab === "decoder"
                  ? "bg-active text-text font-medium shadow-sm"
                  : "text-comment hover:text-text hover:bg-hover/50"
              }`}
              onClick={() => setActiveTab("decoder")}
            >
              Decoder
            </button>
            <button
              className={`px-3 py-1 rounded transition-colors ${
                activeTab === "templates"
                  ? "bg-active text-text font-medium shadow-sm"
                  : "text-comment hover:text-text hover:bg-hover/50"
              }`}
              onClick={() => setActiveTab("templates")}
            >
              Templates ({templates.length})
            </button>
          </div>

          {onClose && (
            <button
              onClick={onClose}
              className="p-1 text-comment hover:text-text hover:bg-active rounded transition-colors"
              title="Close"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Main Tab Content */}
      <div className="flex-1 overflow-y-auto p-4 md:p-6 bg-editor">
        <div className="max-w-4xl mx-auto space-y-4">
          {activeTab === "editor" && (
            <>
              {/* Algorithm & Secret */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-comment mb-1.5">Algorithm</label>
                  <select
                    value={algorithm}
                    onChange={(e) => setAlgorithm(e.target.value as JwtAlgorithm)}
                    className="w-full bg-panel border border-border rounded px-2.5 py-1.5 text-xs text-text focus:border-accent outline-none transition-colors"
                  >
                    <option value="HS256">HS256 (HMAC SHA-256)</option>
                    <option value="HS384">HS384 (HMAC SHA-384)</option>
                    <option value="HS512">HS512 (HMAC SHA-512)</option>
                    <option value="none">none (Unsigned Token)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-comment mb-1.5">
                    Secret Key {algorithm === "none" && "(Not required for unsigned)"}
                  </label>
                  <input
                    type="text"
                    value={secret}
                    onChange={(e) => setSecret(e.target.value)}
                    disabled={algorithm === "none"}
                    placeholder="Enter signing secret"
                    className="w-full bg-panel border border-border rounded px-2.5 py-1.5 text-xs text-text placeholder:text-comment/60 disabled:opacity-40 focus:border-accent outline-none transition-colors"
                  />
                </div>
              </div>

              {/* Payload Claim Quick Buttons */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-comment font-medium">Quick Claims:</span>
                <button
                  onClick={() => handleAddClaim("exp", getClaimTimestamp(3600))}
                  className="px-2.5 py-1 bg-panel hover:bg-active border border-border rounded text-text transition-colors"
                >
                  +1h Exp
                </button>
                <button
                  onClick={() => handleAddClaim("exp", getClaimTimestamp(86400))}
                  className="px-2.5 py-1 bg-panel hover:bg-active border border-border rounded text-text transition-colors"
                >
                  +1d Exp
                </button>
                <button
                  onClick={() => handleAddClaim("iat", getClaimTimestamp(0))}
                  className="px-2.5 py-1 bg-panel hover:bg-active border border-border rounded text-text transition-colors"
                >
                  Set iat Now
                </button>
                <button
                  onClick={() => handleAddClaim("nbf", getClaimTimestamp(0))}
                  className="px-2.5 py-1 bg-panel hover:bg-active border border-border rounded text-text transition-colors"
                >
                  Set nbf Now
                </button>
              </div>

              {/* JSON Editors */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-comment">Header (JSON)</label>
                  </div>
                  <textarea
                    rows={7}
                    value={headerJson}
                    onChange={(e) => setHeaderJson(e.target.value)}
                    className="w-full font-mono text-xs bg-panel border border-border rounded p-2.5 text-text focus:border-accent outline-none transition-colors resize-y"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-comment">Payload (JSON)</label>
                  </div>
                  <textarea
                    rows={7}
                    value={payloadJson}
                    onChange={(e) => setPayloadJson(e.target.value)}
                    className="w-full font-mono text-xs bg-panel border border-border rounded p-2.5 text-text focus:border-accent outline-none transition-colors resize-y"
                  />
                </div>
              </div>

              {/* Parse Error */}
              {parseError && (
                <div className="text-xs text-status-error bg-status-error/10 border border-status-error/30 rounded px-3 py-2 font-mono">
                  {parseError}
                </div>
              )}

              {/* Encoded Token Result */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-text">Generated Encoded JWT</label>
                  <CopyButton
                    text={generatedJwt}
                    label="JWT"
                    copied={copiedKey === "jwt"}
                    onCopy={() => copyToClipboard("jwt", generatedJwt, "JWT")}
                  />
                </div>
                <textarea
                  readOnly
                  rows={3}
                  value={generatedJwt}
                  className="w-full font-mono text-xs bg-panel border border-border rounded p-2.5 text-text select-all focus:border-accent outline-none transition-colors resize-none"
                />
              </div>

              {/* Save / Update Template Bar */}
              <div className="pt-3 border-t border-border space-y-2">
                {loadedTemplate && (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-comment">
                      Editing template <span className="font-semibold text-text">{loadedTemplate.name}</span>
                      {hasTemplateChanges && <span className="text-accent"> · Unsaved changes</span>}
                    </span>
                    <button
                      onClick={handleDetachTemplate}
                      className="text-comment hover:text-text transition-colors"
                      title="Stop editing this template"
                    >
                      Stop editing
                    </button>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="Template name (e.g. Admin Token)"
                    value={templateName}
                    onChange={(e) => setTemplateName(e.target.value)}
                    className="flex-1 bg-panel border border-border rounded px-3 py-1.5 text-xs text-text placeholder:text-comment/60 focus:border-accent outline-none transition-colors"
                  />
                  {loadedTemplate ? (
                    <>
                      <button
                        onClick={handleUpdateTemplate}
                        disabled={!canSaveTemplates || !hasTemplateChanges || !templateName.trim()}
                        className="px-3.5 py-1.5 bg-active hover:bg-hover text-text border border-border text-xs font-medium rounded transition-colors disabled:opacity-50 whitespace-nowrap"
                      >
                        Update Template
                      </button>
                      <button
                        onClick={handleSaveTemplate}
                        disabled={!canSaveTemplates || !templateName.trim()}
                        className="px-3.5 py-1.5 bg-panel hover:bg-active text-text border border-border text-xs font-medium rounded transition-colors disabled:opacity-50 whitespace-nowrap"
                      >
                        Save as New
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={handleSaveTemplate}
                      disabled={!canSaveTemplates || !templateName.trim()}
                      className="px-3.5 py-1.5 bg-panel hover:bg-active text-text border border-border text-xs font-medium rounded transition-colors disabled:opacity-50 whitespace-nowrap"
                    >
                      Save as Template
                    </button>
                  )}
                </div>
              </div>
            </>
          )}

          {activeTab === "decoder" && (
            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-comment">JWT Token to Decode</label>
                  <div className="flex items-center gap-2">
                    {generatedJwt && (
                      <button onClick={() => setInputTokenToDecode(generatedJwt)} className={secondaryButtonClass}>
                        Use Generated JWT
                      </button>
                    )}
                    {inputTokenToDecode && (
                      <button onClick={() => setInputTokenToDecode("")} className={secondaryButtonClass}>
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                <textarea
                  rows={4}
                  value={inputTokenToDecode}
                  onChange={(e) => setInputTokenToDecode(e.target.value)}
                  placeholder="Paste JWT token here..."
                  className="w-full font-mono text-xs bg-panel border border-border rounded p-2.5 text-text placeholder:text-comment/60 focus:border-accent outline-none transition-colors"
                />
              </div>

              {!decoded ? (
                <div className="text-xs text-comment text-center py-10">
                  Paste a JWT above to see its decoded header and payload.
                </div>
              ) : decoded.isValid ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-semibold text-accent">Decoded Header</span>
                      <CopyButton
                        text={decodedHeaderJson}
                        label="Header"
                        copied={copiedKey === "header"}
                        onCopy={() => copyToClipboard("header", decodedHeaderJson, "Header")}
                      />
                    </div>
                    <pre className="font-mono text-xs bg-panel border border-border rounded p-2.5 overflow-x-auto text-text">
                      {decodedHeaderJson}
                    </pre>
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-xs font-semibold text-alt">Decoded Payload</span>
                      <CopyButton
                        text={decodedPayloadJson}
                        label="Payload"
                        copied={copiedKey === "payload"}
                        onCopy={() => copyToClipboard("payload", decodedPayloadJson, "Payload")}
                      />
                    </div>
                    <pre className="font-mono text-xs bg-panel border border-border rounded p-2.5 overflow-x-auto text-text">
                      {decodedPayloadJson}
                    </pre>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-status-error bg-status-error/10 border border-status-error/30 rounded p-3 font-mono">
                  {decoded.error || "Invalid token structure"}
                </div>
              )}
            </div>
          )}

          {activeTab === "templates" && (
            <div className="space-y-3">
              {templateStore !== MEMORY_STORE && (
                <div className="text-[11px] text-comment">
                  Saved in <span className="font-mono">{TEMPLATES_FILE}</span> for this project and listed in{" "}
                  <span className="font-mono">{GITIGNORE_FILE}</span>, so secrets aren't committed to git.
                </div>
              )}
              {templatesStatus === "loading" ? (
                <div className="text-xs text-comment text-center py-10">Loading templates…</div>
              ) : templatesStatus === "error" ? (
                <div className="text-xs text-status-error bg-status-error/10 border border-status-error/30 rounded p-3">
                  Could not read {TEMPLATES_FILE}: {templatesError}. Fix or remove the file, then reopen this tab.
                  Saving templates is disabled so the file isn't overwritten.
                </div>
              ) : templates.length === 0 ? (
                <div className="text-xs text-comment text-center py-10">
                  No saved templates yet. Customize claims in the Generator and click "Save as Template".
                </div>
              ) : (
                templates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="flex items-center justify-between p-3 border border-border rounded bg-panel hover:bg-surface transition-colors"
                  >
                    <div>
                      <div className="text-xs font-semibold text-text">
                        {tpl.name}
                        {tpl.id === loadedTemplateId && <span className="font-normal text-accent"> · Loaded</span>}
                      </div>
                      <div className="text-[11px] text-comment mt-0.5">
                        Alg: {tpl.algorithm} | Key: {tpl.secret || "(none)"}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleLoadTemplate(tpl)}
                        className="px-3 py-1 text-xs bg-active hover:bg-hover text-text border border-border rounded font-medium transition-colors"
                      >
                        Load
                      </button>
                      <button
                        onClick={() => handleDeleteTemplate(tpl.id)}
                        className="p-1 text-comment hover:text-status-error rounded transition-colors"
                        title="Delete template"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const JwtFakerModal = JwtFakerTab;
export default JwtFakerTab;
