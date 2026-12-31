import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { expect, it, vi } from 'vitest'
import { scan } from '../api/_lib/tasks/scan-attachments'
import { AUTH_STUB } from './helpers'

it('solo libera el objeto analizado y limpio', async () => {
  const db = new PGlite()
  await db.exec(AUTH_STUB)
  await db.exec("insert into storage.buckets(id) values ('attachments'); create policy base on storage.objects for select to authenticated using(true); insert into storage.objects(bucket_id,name) values ('attachments','a'),('attachments','b')")
  await db.exec(readFileSync('supabase/attachments_quarantine.sql', 'utf8'))
  await db.exec('set role authenticated')
  const visible = async () => (await db.query('select name from storage.objects')).rows
  expect(await visible()).toEqual([])
  await expect(db.query('select * from public.scan_pending()')).rejects.toThrow(/permission denied/)
  await db.exec("reset role; set role service_role; select public.scan_finish(id,name,name='a') from public.scan_pending(); reset role; set role authenticated")
  expect(await visible()).toEqual([{ name: 'a' }])
  await db.close()
})

it('un error de análisis no se interpreta como limpio', async () => {
  const engine = vi.fn().mockResolvedValueOnce(Response.json({ clean: false })).mockResolvedValueOnce(Response.json({ clean: 'yes' }))
  vi.stubGlobal('fetch', engine)
  try {
    const run = () => scan(new Blob(['test']), 'https://scanner.example', 'test')
    expect(await run()).toBe(false)
    await expect(run()).rejects.toThrow()
  } finally { vi.unstubAllGlobals() }
})
