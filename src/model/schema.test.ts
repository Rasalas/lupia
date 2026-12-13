import { expect, it } from 'vitest'
import { sqlSchema } from './schema'

it('liest Tabellen, zusammengesetzte Schlüssel und Verweise ohne SQL auszuführen', () => {
  const tables = sqlSchema(`
    -- CREATE TABLE ignored(id INT);
    CREATE TABLE IF NOT EXISTS "public"."Kunden" ("id" BIGINT PRIMARY KEY, name TEXT DEFAULT 'x,y;z');
    CREATE TABLE posten (a int NOT NULL, b int, summe decimal(12,2), PRIMARY KEY(a,b),
      CONSTRAINT fk FOREIGN KEY (a) REFERENCES public."Kunden"("id"));
    ALTER TABLE ONLY posten ADD CONSTRAINT fk2 FOREIGN KEY (b) REFERENCES posten(a);
    INSERT INTO posten VALUES ('CREATE TABLE ignored(id INT);', 2, 0);
  `)
  expect(tables.map((t) => t.name)).toEqual(['public.Kunden', 'posten'])
  expect(tables[0].columns[0].primary).toBe(true)
  expect(tables[1].columns[0]).toMatchObject({ primary: true, required: true, reference: { table: 'public.Kunden', column: 'id' } })
  expect(tables[1].columns[1]).toMatchObject({ primary: true, reference: { table: 'posten', column: 'a' } })
  expect(tables[1].columns[2].type).toBe('decimal(12, 2)')
})
it('liest MySQL-Bezeichner und direkte Verweise und lässt Abfragen in Ruhe', () => {
  expect(sqlSchema('SELECT 1;')).toEqual([])
  expect(sqlSchema('CREATE TABLE `eintrag` (id INT, nummer INT REFERENCES liste(id))')[0].columns[1].reference)
    .toEqual({ table: 'liste', column: 'id' })
})
it('zeigt nur einfache INSERT-Werte in Spaltenreihenfolge und unterscheidet fehlende Werte von NULL', () => {
  const [table] = sqlSchema(`CREATE TABLE kunden (id int, name text, konto decimal);
    INSERT INTO kunden (name,id) VALUES ('O''Brien; GmbH',1), (NULL,2), (now(),3);
    INSERT INTO kunden VALUES (4, 'test', -2.50);`)
  expect(table.rows).toEqual([[ '1', "O'Brien; GmbH", undefined ], ['2', null, undefined], ['4', 'test', '-2.50']])
})
it('liest jeden Fremdschlüssel einer gemeinsamen ALTER-Anweisung', () => {
  const [a] = sqlSchema(`CREATE TABLE team(a int,b int);
    ALTER TABLE team ADD CONSTRAINT x FOREIGN KEY(a) REFERENCES users(id),
      ADD CONSTRAINT y FOREIGN KEY(b) REFERENCES users(manager);`)
  expect(a.columns.map(c => c.reference?.column)).toEqual(['id','manager'])
})

it('liest längere VALUES-Listen, INSERT IGNORE und REPLACE',()=>{
  const [table]=sqlSchema('CREATE TABLE messung(id INT); INSERT IGNORE INTO messung VALUES '+Array.from({length:51},(_,i)=>'('+i+')').join(',')+'; REPLACE INTO messung VALUES (77);')
  expect(table.rows).toHaveLength(52)
  expect(table.rows.at(-1)).toEqual(['77'])
})
