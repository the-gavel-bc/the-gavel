begin;
select no_plan();
-- The stored-content validator and the write validator must agree on the same
-- documents. They are separate copies of one rule set, so this table is what
-- catches a rule changed in only one of them (see migration 20261128010000).
-- Why they stay separate (ARCH-001): is_valid_draft_document (stored content,
-- used by publish, submit, restore and public reads) and
-- is_valid_draft_document_for_write (editor saves) are deliberately NOT merged.
-- The write validator is stricter on character content only: image alt,
-- caption, credit and name must be free of control and bidirectional
-- characters (is_safe_draft_scalar), and link text must pass
-- is_safe_editorial_text. The stored validator tolerates those, so a document
-- saved before those rules existed still publishes and reads. Every
-- structural rule must agree; the tables below pin that, and the last block
-- pins the one intentional difference.
create function pg_temp.doc(attrs jsonb) returns jsonb language sql as $$
  select jsonb_build_object('format','gavel-draft','version',2,'document',
    jsonb_build_object('type','doc','content',jsonb_build_array(
      jsonb_build_object('type','image','attrs',attrs))));
$$;
create temp table cases(label text, document jsonb) on commit drop;
insert into cases
select label, pg_temp.doc(jsonb_build_object('assetId','60000000-0000-0000-0000-000000000701') || attrs)
from (values
  ('plain image', '{"alt":"Rally","caption":null}'::jsonb),
  ('caption, credit and name', '{"alt":"Rally","caption":"On the quad","credit":"Jane Doe","name":"rally.jpg"}'),
  ('null credit and name', '{"alt":"Rally","caption":null,"credit":null,"name":null}'),
  ('unknown key', '{"alt":"Rally","caption":null,"src":"x"}'),
  ('empty alt', '{"alt":"","caption":null}'),
  ('alt over 240', jsonb_build_object('alt',repeat('a',241),'caption',null)),
  ('credit at 240', jsonb_build_object('alt','a','caption',null,'credit',repeat('a',240))),
  ('credit over 240', jsonb_build_object('alt','a','caption',null,'credit',repeat('a',241))),
  ('name over 200', jsonb_build_object('alt','a','caption',null,'name',repeat('a',201))),
  ('non-text credit', '{"alt":"Rally","caption":null,"credit":5}'),
  ('leading space in credit', '{"alt":"Rally","caption":null,"credit":" Jane"}'),
  ('trailing space in alt', '{"alt":"Rally ","caption":null}'),
  ('leading no-break space in credit', jsonb_build_object('alt','a','caption',null,'credit',U&'\00A0Jane')),
  ('trailing ideographic space in caption', jsonb_build_object('alt','a','caption',U&'On the quad\3000')),
  ('trailing narrow no-break space in name', jsonb_build_object('alt','a','caption',null,'name',U&'rally.jpg\202F')),
  ('interior no-break space is fine', jsonb_build_object('alt',U&'a\00A0b','caption',null))
) v(label, attrs);
select is(private.is_valid_draft_document(document),
  private.is_valid_draft_document_for_write(document),
  'both validators agree: ' || label)
from cases order by label;
-- Spot checks so the table cannot agree on the wrong answer everywhere.
select ok(private.is_valid_draft_document(document), 'valid: ' || label)
from cases where label in ('plain image','caption, credit and name','null credit and name','credit at 240','interior no-break space is fine');
select ok(not private.is_valid_draft_document(document), 'rejected: ' || label)
from cases where label in ('unknown key','empty alt','credit over 240','leading no-break space in credit',
  'trailing ideographic space in caption','trailing narrow no-break space in name','trailing space in alt');
-- Structural rules and the shared limits must agree between the validators.
create function pg_temp.doc2(body jsonb, v integer default 2) returns jsonb language sql as $$
  select jsonb_build_object('format','gavel-draft','version',v,'document',jsonb_build_object('type','doc','content',body));
$$;
create function pg_temp.para(inline jsonb) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('type','paragraph','content',inline));
$$;
create function pg_temp.nest(n integer) returns jsonb language plpgsql as $$
declare node jsonb := '{"type":"paragraph","content":[{"type":"text","text":"x"}]}'; i integer;
begin
  for i in 1..n loop node := jsonb_build_object('type','blockquote','content',jsonb_build_array(node)); end loop;
  return jsonb_build_array(node);
end;
$$;
create temp table structure_cases(label text, document jsonb, expected boolean) on commit drop;
insert into structure_cases values
  ('plain paragraph', pg_temp.doc2(pg_temp.para('[{"type":"text","text":"Hello"}]')), true),
  ('marks bold and italic', pg_temp.doc2(pg_temp.para('[{"type":"text","text":"Hi","marks":[{"type":"bold"},{"type":"italic"}]}]')), true),
  ('https link', pg_temp.doc2(pg_temp.para('[{"type":"text","text":"Hi","marks":[{"type":"link","attrs":{"href":"https://example.com/a"}}]}]')), true),
  ('javascript link', pg_temp.doc2(pg_temp.para('[{"type":"text","text":"Hi","marks":[{"type":"link","attrs":{"href":"javascript:alert(1)"}}]}]')), false),
  ('duplicate mark', pg_temp.doc2(pg_temp.para('[{"type":"text","text":"Hi","marks":[{"type":"bold"},{"type":"bold"}]}]')), false),
  ('unknown mark', pg_temp.doc2(pg_temp.para('[{"type":"text","text":"Hi","marks":[{"type":"underline"}]}]')), false),
  ('empty text node', pg_temp.doc2(pg_temp.para('[{"type":"text","text":""}]')), false),
  ('unknown node type', pg_temp.doc2('[{"type":"table","content":[]}]'), false),
  ('hard break with extra key', pg_temp.doc2(pg_temp.para('[{"type":"hardBreak","attrs":{}}]')), false),
  ('heading level 2', pg_temp.doc2('[{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"H"}]}]'), true),
  ('heading level 4', pg_temp.doc2('[{"type":"heading","attrs":{"level":4},"content":[{"type":"text","text":"H"}]}]'), false),
  ('ordered list start 3', pg_temp.doc2('[{"type":"orderedList","attrs":{"start":3},"content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"a"}]}]}]}]'), true),
  ('ordered list start 0', pg_temp.doc2('[{"type":"orderedList","attrs":{"start":0},"content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"a"}]}]}]}]'), false),
  ('list item not starting with paragraph', pg_temp.doc2('[{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"blockquote","content":[{"type":"paragraph"}]}]}]}]'), false),
  ('empty blockquote', pg_temp.doc2('[{"type":"blockquote","content":[]}]'), false),
  ('nesting at the depth limit', pg_temp.doc2(pg_temp.nest(13)), true),
  ('nesting past the depth limit', pg_temp.doc2(pg_temp.nest(14)), false),
  ('image in a version 1 document', pg_temp.doc2('[{"type":"image","attrs":{"assetId":"60000000-0000-0000-0000-000000000701","alt":"a","caption":null}}]',1), false),
  ('duplicate image asset', pg_temp.doc2('[{"type":"image","attrs":{"assetId":"60000000-0000-0000-0000-000000000701","alt":"a","caption":null}},{"type":"image","attrs":{"assetId":"60000000-0000-0000-0000-000000000701","alt":"b","caption":null}}]'), false),
  ('bad asset id', pg_temp.doc2('[{"type":"image","attrs":{"assetId":"nope","alt":"a","caption":null}}]'), false),
  ('wrong format', '{"format":"other","version":1,"document":{"type":"doc","content":[]}}', false),
  ('unsupported version', pg_temp.doc2(pg_temp.para('[{"type":"text","text":"x"}]'),3), false);
select is(private.is_valid_draft_document(document), expected, 'stored validator: ' || label) from structure_cases order by label;
select is(private.is_valid_draft_document_for_write(document), expected, 'write validator: ' || label) from structure_cases order by label;

-- The one intentional difference: an interior control character in an image
-- field is refused when writing but tolerated in already-stored content.
select ok(not private.is_valid_draft_document_for_write(pg_temp.doc(
  jsonb_build_object('assetId','60000000-0000-0000-0000-000000000701','alt',U&'a\0001b','caption',null))),
  'the write validator refuses a control character inside alt text');
select ok(private.is_valid_draft_document(pg_temp.doc(
  jsonb_build_object('assetId','60000000-0000-0000-0000-000000000701','alt',U&'a\0001b','caption',null))),
  'the stored validator tolerates it (documented difference)');
select * from finish();
rollback;
