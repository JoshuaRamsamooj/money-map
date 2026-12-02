import { useEffect, useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Ionicons } from '@expo/vector-icons';
import {
  Badge,
  Banner,
  Button,
  Card,
  Chip,
  Divider,
  EmptyState,
  IconBubble,
  Loading,
  Money,
  MoneyInput,
  Screen,
  Segmented,
  T,
  confirm,
  notify,
  useResponsive,
  type IconName,
} from '@/components/ui';
import { api } from '@/lib/api';
import { accountColor, accountTypeMeta, centsToInput, isLiability, money, parseMoney, relativeTime, shortDate } from '@/lib/format';
import { useAccounts, useApiMutation, useImports } from '@/lib/queries';
import type { Account, CsvMapping, ImportPreview, ImportResult } from '@/lib/types';
import { colors, radius, space } from '@/theme';

const STEPS = ['Account', 'File', 'Review', 'Done'];
const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'ui-monospace, SFMono-Regular, Menlo, monospace' });

async function readPickedFile(asset: DocumentPicker.DocumentPickerAsset): Promise<string> {
  if (Platform.OS === 'web') {
    if (asset.file) return asset.file.text();
    return (await fetch(asset.uri)).text();
  }
  try {
    return await new File(asset.uri).text();
  } catch {
    return (await fetch(asset.uri)).text();
  }
}

const formatBytes = (n: number | null) =>
  !n ? '' : n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;

export default function ImportScreen() {
  const params = useLocalSearchParams<{ accountId?: string }>();
  const { isWide } = useResponsive();
  const accounts = useAccounts();
  const imports = useImports();
  const [accountId, setAccountId] = useState<string | null>(params.accountId ?? null);
  const [csv, setCsv] = useState<string | null>(null);
  const [filename, setFilename] = useState<string | null>(null);
  const [fileSize, setFileSize] = useState<number | null>(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [endingBalance, setEndingBalance] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);

  useEffect(() => {
    if (params.accountId) setAccountId(params.accountId);
  }, [params.accountId]);

  const account = accounts.data?.accounts.find((a) => a.id === accountId) ?? null;
  const liability = account ? isLiability(account.type) : false;

  const runPreview = async (text: string, accId: string, mapping?: CsvMapping) => {
    setPreviewing(true);
    setPreviewError(null);
    try {
      const p = await api<ImportPreview>('/imports/preview', { body: { csv: text, accountId: accId, mapping } });
      setPreview(p);
      if (!mapping) {
        const acc = accounts.data?.accounts.find((a) => a.id === accId);
        const sug = p.suggestedEndingBalance;
        setEndingBalance(sug === null ? '' : centsToInput(acc && isLiability(acc.type) ? -sug : sug));
      }
    } catch (e) {
      setPreviewError((e as Error).message);
    } finally {
      setPreviewing(false);
    }
  };

  // Re-detect when the file or account changes.
  useEffect(() => {
    if (csv && accountId) void runPreview(csv, accountId);
    else setPreview(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [csv, accountId]);

  const updateMapping = (patch: Partial<CsvMapping>) => {
    if (!preview || !csv || !accountId) return;
    void runPreview(csv, accountId, { ...preview.mapping, ...patch });
  };

  const pickFile = async () => {
    const res = await DocumentPicker.getDocumentAsync({
      type: ['text/csv', 'text/comma-separated-values', 'application/vnd.ms-excel', 'text/plain', '*/*'],
      copyToCacheDirectory: true,
    });
    if (res.canceled || !res.assets?.length) return;
    const asset = res.assets[0];
    try {
      const text = await readPickedFile(asset);
      setFilename(asset.name);
      setFileSize(asset.size ?? text.length);
      setResult(null);
      setCsv(text);
    } catch (e) {
      notify("Couldn't read that file", (e as Error).message);
    }
  };

  const usePasted = () => {
    if (!pasteText.trim()) return;
    setFilename('Pasted CSV');
    setFileSize(pasteText.length);
    setResult(null);
    setCsv(pasteText);
  };

  const commit = useApiMutation(() => {
    let end: number | null = null;
    if (endingBalance.trim()) {
      const v = parseMoney(endingBalance);
      if (v === null) throw new Error('Ending balance is not a valid amount');
      end = liability ? -v : v;
    }
    return api<ImportResult>('/imports', {
      body: { accountId, csv, mapping: preview?.mapping, filename, ...(end !== null ? { endingBalance: end } : {}) },
    });
  });

  const doImport = async () => {
    try {
      const r = await commit.mutateAsync();
      setResult(r);
    } catch (e) {
      notify('Import failed', (e as Error).message);
    }
  };

  const reset = () => {
    setCsv(null);
    setFilename(null);
    setFileSize(null);
    setPreview(null);
    setResult(null);
    setPasteText('');
    setEndingBalance('');
  };

  const undo = useApiMutation((id: string) => api(`/imports/${id}`, { method: 'DELETE' }));

  const step = result ? 3 : csv && accountId ? 2 : accountId ? 1 : 0;

  if (accounts.isLoading) return <Screen title="Import"><Loading /></Screen>;

  const list = accounts.data?.accounts ?? [];

  const main = (
    <View style={{ gap: space.lg }}>
      <Stepper current={step} />
      {list.length === 0 ? (
        <Card>
          <EmptyState
            icon="wallet-outline"
            title="Add an account first"
            message="Transactions are imported into one of your accounts. Create the account, then come back to upload its CSV."
            action={<Button title="Go to accounts" icon="add" onPress={() => router.push('/accounts')} />}
          />
        </Card>
      ) : result ? (
        <DoneCard result={result} account={account} onAnother={reset} />
      ) : (
        <>
          <StepCard n={1} title="Choose an account" done={!!accountId} summary={account ? account.name : undefined}>
            <View style={{ gap: space.sm }}>
              {list.map((a) => (
                <AccountOption key={a.id} account={a} selected={a.id === accountId} onPress={() => setAccountId(a.id)} />
              ))}
            </View>
          </StepCard>

          <StepCard n={2} title="Upload your CSV" done={!!csv} disabled={!accountId}>
            {csv ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surfaceAlt }}>
                <IconBubble icon="document-text-outline" color={colors.primary} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T variant="bodyStrong" numberOfLines={1}>{filename}</T>
                  <T variant="caption">{formatBytes(fileSize)}{preview ? ` · ${preview.count} transactions found` : ''}</T>
                </View>
                <Button title="Change" variant="secondary" size="sm" onPress={reset} />
              </View>
            ) : (
              <View style={{ gap: space.md }}>
                <Pressable
                  onPress={accountId ? pickFile : undefined}
                  style={({ hovered }: any) => ({
                    borderWidth: 2,
                    borderStyle: 'dashed',
                    borderColor: hovered ? colors.primary : colors.borderStrong,
                    borderRadius: radius.lg,
                    paddingVertical: space.xxl,
                    alignItems: 'center',
                    gap: space.sm,
                    backgroundColor: hovered ? colors.primarySoft : colors.surfaceAlt,
                  })}
                >
                  <Ionicons name="cloud-upload-outline" size={34} color={colors.primary} />
                  <T variant="bodyStrong">Choose CSV file</T>
                  <T variant="caption" center>Export transactions from your bank's website as CSV.{'\n'}Most formats are detected automatically.</T>
                </Pressable>
                <Pressable onPress={() => setPasteOpen((v) => !v)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' }}>
                  <Ionicons name={pasteOpen ? 'chevron-down' : 'chevron-forward'} size={16} color={colors.primary} />
                  <T variant="bodyStrong" color={colors.primary} style={{ fontSize: 14 }}>Or paste CSV text</T>
                </Pressable>
                {pasteOpen && (
                  <View>
                    <TextInput
                      value={pasteText}
                      onChangeText={setPasteText}
                      multiline
                      autoCapitalize="none"
                      autoCorrect={false}
                      placeholder={'Date,Description,Amount\n2026-11-01,Coffee,-4.50'}
                      placeholderTextColor={colors.textSubtle}
                      style={[
                        { minHeight: 140, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: space.md, fontFamily: MONO, fontSize: 13, color: colors.text, textAlignVertical: 'top', marginBottom: space.sm },
                        Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null,
                      ]}
                    />
                    <Button title="Use pasted text" variant="secondary" icon="clipboard-outline" onPress={usePasted} disabled={!pasteText.trim()} />
                  </View>
                )}
              </View>
            )}
          </StepCard>

          {csv && accountId && (
            <StepCard n={3} title="Review & import" done={false}>
              {previewError && <Banner tone="danger" title="We couldn't read this file" message={previewError} />}
              {!preview && previewing && <Loading label="Reading your file…" />}
              {preview && (
                <ReviewSection preview={preview} busy={previewing} liability={liability} updateMapping={updateMapping} endingBalance={endingBalance} setEndingBalance={setEndingBalance} onImport={doImport} importing={commit.isPending} />
              )}
            </StepCard>
          )}
        </>
      )}
    </View>
  );

  const side = (
    <View style={{ gap: space.lg }}>
      <Card>
        <T variant="h3" style={{ marginBottom: space.md }}>Recent imports</T>
        {imports.isLoading ? (
          <Loading />
        ) : !imports.data?.imports.length ? (
          <T variant="caption">No imports yet. Your upload history will appear here.</T>
        ) : (
          imports.data.imports.map((imp, i) => (
            <View key={imp.id}>
              {i > 0 && <Divider />}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md }}>
                <IconBubble icon={imp.source === 'csv' ? 'document-text-outline' : 'git-network-outline'} color={imp.source === 'csv' ? colors.primary : colors.accent} size={36} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T variant="bodyStrong" numberOfLines={1} style={{ fontSize: 14 }}>{imp.filename ?? `${imp.source} feed`}</T>
                  <T variant="caption" numberOfLines={1} style={{ fontSize: 12 }}>
                    {imp.accountName}
                    {imp.userName ? ` · ${imp.userName.split(' ')[0]}` : ''} · {relativeTime(imp.createdAt)}
                  </T>
                  <View style={{ flexDirection: 'row', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                    <Badge label={`${imp.imported} new`} tone="success" />
                    {imp.duplicates > 0 && <Badge label={`${imp.duplicates} skipped`} />}
                    {imp.errors > 0 && <Badge label={`${imp.errors} errors`} tone="danger" />}
                  </View>
                </View>
                <Button
                  title="Undo"
                  size="sm"
                  variant="ghost"
                  icon="arrow-undo-outline"
                  onPress={() =>
                    confirm(
                      'Undo this import?',
                      `This removes the ${imp.imported} transactions it added to ${imp.accountName}.`,
                      () => undo.mutate(imp.id, { onError: (e) => notify('Undo failed', e.message) }),
                      'Undo import',
                    )
                  }
                />
              </View>
            </View>
          ))
        )}
      </Card>
      <Card style={{ backgroundColor: colors.surfaceAlt }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm }}>
          <Ionicons name="git-network-outline" size={18} color={colors.accent} />
          <T variant="h3">Any data source</T>
        </View>
        <T variant="caption" style={{ marginBottom: space.md }}>
          CSV upload is just one input. Every source goes through the same pipeline (dedup, categorization, balance reconciliation), so an automated bank feed can send normalized transactions to:
        </T>
        <View style={{ backgroundColor: '#0F172A', borderRadius: radius.md, padding: space.md }}>
          <Text style={{ fontFamily: MONO, fontSize: 12, color: '#A5B4FC', marginBottom: 6 }}>POST /api/ingest/:accountId</Text>
          <Text style={{ fontFamily: MONO, fontSize: 11.5, color: '#E2E8F0', lineHeight: 17 }}>
            {`{
  "source": "my-bank-feed",
  "transactions": [{
    "date": "2026-11-28",
    "description": "PAYROLL",
    "amount": 312500,   // cents
    "externalId": "txn_123"
  }]
}`}
          </Text>
        </View>
      </Card>
    </View>
  );

  return (
    <Screen
      title="Import"
      subtitle="Bring in transactions from your bank's CSV export"
      onRefresh={() => {
        accounts.refetch();
        imports.refetch();
      }}
    >
      {isWide ? (
        <View style={{ flexDirection: 'row', gap: space.xl, alignItems: 'flex-start' }}>
          <View style={{ flex: 2, minWidth: 0 }}>{main}</View>
          <View style={{ flex: 1, minWidth: 0 }}>{side}</View>
        </View>
      ) : (
        <View style={{ gap: space.xl }}>
          {main}
          {side}
        </View>
      )}
    </Screen>
  );
}

/* ---------- Pieces ---------- */

function Stepper({ current }: { current: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {STEPS.map((label, i) => {
        const done = i < current || (i === 3 && current === 3);
        const active = i === current;
        return (
          <View key={label} style={[{ flexDirection: 'row', alignItems: 'center' }, i < STEPS.length - 1 ? { flex: 1 } : { flexShrink: 0 }]}>
            <View style={{ alignItems: 'center', gap: 4 }}>
              <View
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 14,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: done ? colors.success : active ? colors.primary : colors.surface,
                  borderWidth: done || active ? 0 : 1.5,
                  borderColor: colors.borderStrong,
                }}
              >
                {done ? <Ionicons name="checkmark" size={16} color="#fff" /> : <Text style={{ fontSize: 12, fontWeight: '700', color: active ? '#fff' : colors.textMuted }}>{i + 1}</Text>}
              </View>
              <T variant="caption" style={{ fontSize: 11, fontWeight: active ? '700' : '500' }} color={active ? colors.text : colors.textMuted}>{label}</T>
            </View>
            {i < STEPS.length - 1 && <View style={{ flex: 1, height: 2, backgroundColor: i < current ? colors.success : colors.border, marginHorizontal: 6, marginBottom: 18 }} />}
          </View>
        );
      })}
    </View>
  );
}

function StepCard({ n, title, done, disabled, summary, children }: { n: number; title: string; done: boolean; disabled?: boolean; summary?: string; children: ReactNode }) {
  return (
    <Card style={disabled ? { opacity: 0.5 } : undefined}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.lg }}>
        <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? colors.successSoft : colors.primarySoft }}>
          {done ? <Ionicons name="checkmark" size={15} color={colors.success} /> : <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary }}>{n}</Text>}
        </View>
        <T variant="h3" style={{ flex: 1 }}>{title}</T>
        {summary ? <T variant="caption" numberOfLines={1}>{summary}</T> : null}
      </View>
      <View pointerEvents={disabled ? 'none' : 'auto'}>{children}</View>
    </Card>
  );
}

function AccountOption({ account, selected, onPress }: { account: Account; selected: boolean; onPress: () => void }) {
  const meta = accountTypeMeta(account.type);
  const color = accountColor(account);
  return (
    <Pressable
      onPress={onPress}
      style={({ hovered }: any) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        padding: space.md,
        borderRadius: radius.md,
        borderWidth: selected ? 2 : 1,
        borderColor: selected ? colors.primary : colors.border,
        backgroundColor: selected ? colors.primarySoft : hovered ? colors.surfaceAlt : colors.surface,
      })}
    >
      <IconBubble icon={meta.icon as IconName} color={color} size={36} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <T variant="bodyStrong" numberOfLines={1}>{account.name}</T>
        <T variant="caption" numberOfLines={1}>
          {meta.label}
          {account.institution ? ` · ${account.institution}` : ''}
          {account.lastTransactionDate ? ` · last txn ${shortDate(account.lastTransactionDate)}` : ' · no transactions yet'}
        </T>
      </View>
      <Money cents={account.balance} variant="bodyStrong" />
      <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={20} color={selected ? colors.primary : colors.borderStrong} />
    </Pressable>
  );
}

function ColumnPicker({
  label,
  columns,
  value,
  onChange,
  optional,
  sample,
}: {
  label: string;
  columns: string[];
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  optional?: boolean;
  sample?: string;
}) {
  return (
    <View style={{ marginBottom: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, marginBottom: 6 }}>
        <T variant="label">{label}</T>
        {optional && <T variant="caption" style={{ fontSize: 11 }}>optional</T>}
        {sample ? <T variant="caption" numberOfLines={1} style={{ fontSize: 12, flex: 1 }}>e.g. “{sample}”</T> : null}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {optional && <Chip label="None" selected={value === null || value === undefined} onPress={() => onChange(null)} color={colors.textMuted} />}
        {columns.map((c, i) => (
          <Chip key={i} label={c} selected={value === i} onPress={() => onChange(i)} />
        ))}
      </ScrollView>
    </View>
  );
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ flexGrow: 1, flexBasis: 120, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surfaceAlt }}>
      <T variant="overline">{label}</T>
      <View style={{ marginTop: 4 }}>{children}</View>
    </View>
  );
}

function ReviewSection({
  preview,
  busy,
  liability,
  updateMapping,
  endingBalance,
  setEndingBalance,
  onImport,
  importing,
}: {
  preview: ImportPreview;
  busy: boolean;
  liability: boolean;
  updateMapping: (patch: Partial<CsvMapping>) => void;
  endingBalance: string;
  setEndingBalance: (v: string) => void;
  onImport: () => void;
  importing: boolean;
}) {
  const m = preview.mapping;
  const split = m.amount === null || m.amount === undefined;
  const sample = (i: number | null | undefined) => (i === null || i === undefined ? undefined : preview.sampleRows[0]?.[i]);
  const endError = endingBalance.trim() && parseMoney(endingBalance) === null ? 'Enter a valid amount' : null;

  const setMode = (mode: 'single' | 'split') => {
    if (mode === 'split' && !split) {
      const base = m.amount ?? 0;
      updateMapping({ amount: null, debit: base, credit: Math.min(base + 1, preview.columns.length - 1) });
    } else if (mode === 'single' && split) {
      updateMapping({ amount: m.debit ?? m.credit ?? 0, debit: null, credit: null });
    }
  };

  return (
    <View style={{ opacity: busy ? 0.6 : 1 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginBottom: space.lg }}>
        <Stat label="Transactions">
          <T variant="h3">{preview.count}</T>
        </Stat>
        <Stat label="Money in">
          <Money cents={preview.moneyIn} variant="h3" color={colors.success} />
        </Stat>
        <Stat label="Money out">
          <Money cents={preview.moneyOut} variant="h3" />
        </Stat>
        <Stat label="Date range">
          <T variant="bodyStrong" style={{ fontSize: 14 }}>
            {preview.dateRange ? `${shortDate(preview.dateRange.from)} – ${shortDate(preview.dateRange.to)}` : '—'}
          </T>
        </Stat>
      </View>

      {preview.errorCount > 0 && (
        <Banner
          tone="warning"
          title={`${preview.errorCount} row${preview.errorCount === 1 ? '' : 's'} couldn't be read and will be skipped`}
          message={preview.errors.slice(0, 3).map((e) => `Row ${e.row}: ${e.message}`).join('\n')}
        />
      )}

      <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: space.lg, marginBottom: space.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.md }}>
          <T variant="h3">Column mapping</T>
          <Badge label="Auto-detected" tone="primary" icon="sparkles-outline" />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: space.lg }}>
          <Chip label="First row is a header" icon={m.hasHeader ? 'checkbox' : 'square-outline'} selected={m.hasHeader} onPress={() => updateMapping({ hasHeader: !m.hasHeader })} />
          <Chip label="Flip signs" icon="swap-vertical-outline" selected={m.invert} onPress={() => updateMapping({ invert: !m.invert })} />
        </View>

        <ColumnPicker label="Date" columns={preview.columns} value={m.date} onChange={(v) => v !== null && updateMapping({ date: v })} sample={sample(m.date)} />
        <View style={{ marginBottom: space.md }}>
          <T variant="label" style={{ marginBottom: 6 }}>Date format</T>
          <Segmented
            value={m.dateFormat}
            onChange={(v) => updateMapping({ dateFormat: v })}
            options={[
              { value: 'YMD', label: 'YYYY-MM-DD' },
              { value: 'MDY', label: 'MM/DD/YYYY' },
              { value: 'DMY', label: 'DD/MM/YYYY' },
            ]}
          />
        </View>
        <ColumnPicker label="Description" columns={preview.columns} value={m.description} onChange={(v) => v !== null && updateMapping({ description: v })} sample={sample(m.description)} />

        <View style={{ marginBottom: space.md }}>
          <T variant="label" style={{ marginBottom: 6 }}>Amounts</T>
          <Segmented
            value={split ? 'split' : 'single'}
            onChange={setMode}
            options={[
              { value: 'single', label: 'Single amount column' },
              { value: 'split', label: 'Separate debit & credit' },
            ]}
          />
        </View>
        {split ? (
          <>
            <ColumnPicker label="Debit (money out)" columns={preview.columns} value={m.debit} optional onChange={(v) => updateMapping({ debit: v })} sample={sample(m.debit)} />
            <ColumnPicker label="Credit (money in)" columns={preview.columns} value={m.credit} optional onChange={(v) => updateMapping({ credit: v })} sample={sample(m.credit)} />
          </>
        ) : (
          <ColumnPicker label="Amount" columns={preview.columns} value={m.amount} onChange={(v) => v !== null && updateMapping({ amount: v })} sample={sample(m.amount)} />
        )}
        <ColumnPicker label="Running balance" columns={preview.columns} value={m.balance} optional onChange={(v) => updateMapping({ balance: v })} sample={sample(m.balance)} />

        <T variant="caption">Use “Flip signs” if purchases show up as positive numbers (common for credit cards). Spending should be negative.</T>
      </View>

      <T variant="h3" style={{ marginBottom: space.sm }}>Preview</T>
      <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, overflow: 'hidden', marginBottom: space.lg }}>
        {preview.transactions.length === 0 ? (
          <View style={{ padding: space.lg }}>
            <T variant="caption">No transactions could be read with this mapping.</T>
          </View>
        ) : (
          preview.transactions.map((t, i) => (
            <View
              key={i}
              style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, paddingVertical: 10, backgroundColor: i % 2 ? colors.surfaceAlt : colors.surface }}
            >
              <T variant="caption" style={{ width: 78, fontSize: 12 }}>{shortDate(t.date)}</T>
              <T variant="body" numberOfLines={1} style={{ flex: 1, fontSize: 14 }}>{t.description}</T>
              <Money cents={t.amount} variant="bodyStrong" colored sign style={{ fontSize: 14 }} />
            </View>
          ))
        )}
        {preview.count > preview.transactions.length && (
          <View style={{ padding: space.sm, alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.border }}>
            <T variant="caption" style={{ fontSize: 12 }}>+ {preview.count - preview.transactions.length} more</T>
          </View>
        )}
      </View>

      <MoneyInput
        label={liability ? 'Statement ending balance owed' : 'Statement ending balance'}
        value={endingBalance}
        onChangeText={setEndingBalance}
        error={endError}
        hint={preview.suggestedEndingBalance !== null ? "Taken from the file's balance column. We'll reconcile the account to this balance." : "Optional. We'll reconcile the account to this balance after importing."}
      />
      <Button
        title={`Import ${preview.count} transaction${preview.count === 1 ? '' : 's'}`}
        icon="checkmark-circle-outline"
        size="lg"
        full
        onPress={onImport}
        loading={importing}
        disabled={busy || preview.count === 0 || !!endError}
      />
      <T variant="caption" center style={{ marginTop: space.sm }}>
        Already-imported transactions are detected and skipped, so it's safe to upload overlapping files.
      </T>
    </View>
  );
}

function DoneCard({ result, account, onAnother }: { result: ImportResult; account: Account | null; onAnother: () => void }) {
  const liability = account ? isLiability(account.type) : false;
  return (
    <Card>
      <View style={{ alignItems: 'center', paddingVertical: space.lg, gap: space.sm }}>
        <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.successSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="checkmark-done" size={32} color={colors.success} />
        </View>
        <T variant="h2" center>Import complete</T>
        <T variant="caption" center>{account?.name ?? 'Account'} is up to date.</T>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginVertical: space.lg }}>
        <Stat label="Imported">
          <T variant="h2" color={colors.success}>{result.imported}</T>
        </Stat>
        <Stat label="Duplicates skipped">
          <T variant="h2">{result.duplicates}</T>
        </Stat>
        <Stat label="Errors">
          <T variant="h2" color={result.errors ? colors.danger : colors.text}>{result.errors}</T>
        </Stat>
        <Stat label={liability ? 'Balance owed' : 'New balance'}>
          <T variant="h2">{money(liability ? -result.balance : result.balance)}</T>
        </Stat>
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
        <Button title="View transactions" icon="receipt-outline" onPress={() => router.push('/activity')} style={{ flexGrow: 1 }} />
        <Button title="Import another file" variant="secondary" icon="add" onPress={onAnother} style={{ flexGrow: 1 }} />
      </View>
    </Card>
  );
}
