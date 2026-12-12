#!/usr/bin/env python3
"""Generate the explicitly requested 75-question local QA bank and import DOCX.

Uses only the Python standard library. All questions are basic arithmetic or
logic and are constructed deterministically; no external content is included.
Run: python3 scripts/generate-test-bank.py
"""
import argparse
from collections import Counter
from pathlib import Path
import json
from xml.etree import ElementTree
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

BANK_ID = 'builtin-test-75-v1'
TITLE = '拾题功能测试题库（75题）'
LETTERS = 'ABCDE'


def is_prime(value):
    return value >= 2 and all(value % d for d in range(2, int(value ** 0.5) + 1))


def single_questions():
    cases = []
    for a, b in [(8, 7), (12, 9), (16, 8), (23, 19), (35, 17)]:
        cases.append((f'{a}＋{b} 的计算结果是多少？', a + b,
                      f'把 {a} 与 {b} 相加，得到 {a + b}，所以 {a}＋{b}＝{a + b}。'))
    for a, b in [(18, 9), (25, 7), (42, 16), (63, 28), (90, 37)]:
        cases.append((f'{a}－{b} 的计算结果是多少？', a - b,
                      f'{a} 减去 {b} 等于 {a - b}；验算：{a - b}＋{b}＝{a}。'))
    for a, b in [(3, 7), (4, 8), (6, 9), (7, 8), (9, 9)]:
        cases.append((f'{a}×{b} 的计算结果是多少？', a * b,
                      f'{a}×{b} 表示 {a} 个 {b} 相加，结果为 {a * b}。'))
    for a, b in [(24, 6), (35, 5), (48, 6), (63, 7), (96, 8)]:
        cases.append((f'{a}÷{b} 的计算结果是多少？', a // b,
                      f'因为 {b}×{a // b}＝{a}，所以 {a}÷{b}＝{a // b}。'))
    for a, b in [(17, 5), (26, 7), (31, 6), (43, 8), (50, 9)]:
        cases.append((f'{a} 除以 {b}，商取整数时余数是多少？', a % b,
                      f'{a}＝{b}×{a // b}＋{a % b}，且 {a % b} 小于除数 {b}，所以余数为 {a % b}。'))
    for a in [3, 4, 5, 6, 8]:
        cases.append((f'{a} 的平方是多少？', a * a,
                      f'一个数的平方是这个数与自身相乘：{a}²＝{a}×{a}＝{a * a}。'))
    for a, b in [(4, 2), (5, 3), (7, 4), (9, 5), (12, 6)]:
        cases.append((f'长方形的长为 {a} 厘米、宽为 {b} 厘米，它的周长是多少厘米？', 2 * (a + b),
                      f'长方形周长＝2×（长＋宽）＝2×（{a}＋{b}）＝{2 * (a + b)} 厘米。'))
    for a, b in [(4, 11), (7, 20), (9, 25), (12, 31), (15, 42)]:
        cases.append((f'若 x＋{a}＝{b}，那么 x 等于多少？', b - a,
                      f'等式两边同时减去 {a}，得到 x＝{b}－{a}＝{b - a}。'))
    for start, step in [(2, 2), (1, 3), (5, 5), (4, 4), (3, 6)]:
        values = [start + step * i for i in range(4)]
        answer = start + step * 4
        sequence = '、'.join(map(str, values))
        cases.append((f'数列 {sequence} 中，每后一项都比前一项多 {step}，下一项是多少？', answer,
                      f'相邻两项的差为 {step}，因此下一项为 {values[-1]}＋{step}＝{answer}。'))
    assert len(cases) == 45
    questions = []
    for index, (stem, answer, explanation) in enumerate(cases):
        distractors = [n for n in [answer - 2, answer - 1, answer + 1, answer + 2, answer + 3, answer + 4] if n >= 0][:4]
        position = index % 5
        values = distractors[:position] + [answer] + distractors[position:]
        questions.append({
            'kind': 'single', 'stem': stem,
            'options': [{'key': LETTERS[i], 'text': str(value)} for i, value in enumerate(values)],
            'answer': [LETTERS[position]], 'explanation': explanation,
        })
    return questions


def multiple_questions():
    # Every row has five choices and exactly two, three or four valid choices.
    cases = [
        ('下列数中，哪些是偶数？', [2, 3, 5, 8, 9], lambda n: n % 2 == 0,
         '偶数能被 2 整除。'),
        ('下列数中，哪些是奇数？', [2, 3, 5, 7, 9], lambda n: n % 2 == 1,
         '奇数除以 2 的余数为 1。'),
        ('下列数中，哪些是 3 的倍数？', [3, 4, 6, 9, 10], lambda n: n % 3 == 0,
         '3 的倍数能被 3 整除。'),
        ('下列数中，哪些是 5 的倍数？', [5, 10, 12, 15, 20], lambda n: n % 5 == 0,
         '整数末位是 0 或 5 时，它是 5 的倍数。'),
        ('下列数中，哪些是 12 的正因数？', [1, 3, 5, 7, 12], lambda n: 12 % n == 0,
         '12 的正因数能整除 12；12 的全部正因数为 1、2、3、4、6、12。'),
        ('下列数中，哪些是 18 的正因数？', [2, 4, 6, 8, 10], lambda n: 18 % n == 0,
         '18 的全部正因数为 1、2、3、6、9、18。'),
        ('下列数中，哪些是质数？', [2, 3, 4, 7, 11], is_prime,
         '质数是大于 1、只有 1 和自身两个正因数的整数；4＝2×2 不是质数。'),
        ('下列数中，哪些是合数？', [1, 4, 5, 9, 13], lambda n: n > 1 and not is_prime(n),
         '合数是大于 1 且除 1 和自身之外还有正因数的整数；4＝2×2，9＝3×3，1 既不是质数也不是合数。'),
        ('下列数中，哪些是整数的平方？', [1, 4, 6, 9, 12], lambda n: int(n ** 0.5) ** 2 == n,
         '1＝1²、4＝2²、9＝3²；6 和 12 不是整数的平方。'),
        ('下列数中，哪些严格大于 10？', [9, 11, 12, 13, 14], lambda n: n > 10,
         '严格大于 10 要满足数值超过 10；9 小于 10。'),
        ('下列数中，哪些是负数？', [-3, -1, 0, 2, 4], lambda n: n < 0,
         '负数小于 0；0 既不是正数也不是负数，2 和 4 是正数。'),
        ('下列数中，哪些在 2 到 8 的范围内（包含 2 和 8）？', [0, 2, 5, 8, 10], lambda n: 2 <= n <= 8,
         '要同时满足不小于 2 且不大于 8，两个端点也符合条件。'),
        ('下列数中，哪些满足 x²＝9？', [-3, -2, 0, 2, 3], lambda n: n * n == 9,
         '（－3）²＝9，3²＝9；（－2）²和 2²都等于 4，0²＝0。'),
        ('下列算式中，哪些结果等于 12？', ['3×4', '24÷2', '9＋2', '15－3', '2×5'],
         lambda text: text in ['3×4', '24÷2', '15－3'],
         '3×4＝12，24÷2＝12，9＋2＝11，15－3＝12，2×5＝10。'),
        ('下列数对中，哪些两个数相加等于 10？', ['1 和 9', '2 和 8', '3 和 6', '4 和 6', '5 和 5'],
         lambda text: text != '3 和 6',
         '1＋9＝10，2＋8＝10，3＋6＝9，4＋6＝10，5＋5＝10。'),
    ]
    questions = []
    for index, (stem, values, accepts, reason) in enumerate(cases):
        offset = index % 5
        values = values[offset:] + values[:offset]
        valid = [str(value) for value in values if accepts(value)]
        questions.append({
            'kind': 'multiple', 'stem': stem,
            'options': [{'key': LETTERS[i], 'text': str(value)} for i, value in enumerate(values)],
            'answer': [LETTERS[i] for i, value in enumerate(values) if accepts(value)],
            'explanation': reason + '本题符合条件的选项内容为：' + '；'.join(valid) + '。',
        })
    return questions


def judgment_questions():
    cases = [
        ('0 是偶数。', True, '0＝2×0，所以 0 可以被 2 整除，是偶数。'),
        ('1 是质数。', False, '质数必须大于 1，且恰有两个正因数；1 只有一个正因数，所以不是质数。'),
        ('7＋8＝15。', True, '7＋8 的和为 15，因此等式成立。'),
        ('6×7＝40。', False, '6×7＝42，结果不是 40。'),
        ('正方形的四条边长度都相等。', True, '正方形是四条边相等、四个角都是直角的四边形。'),
        ('所有长方形的四条边长度都相等。', False, '长方形只要求两组对边分别相等，例如长 4、宽 2 的长方形四边不全相等。'),
        ('任意整数乘以 0，结果都是 0。', True, '乘以 0 表示取零个该数，乘积为 0。'),
        ('负数都大于 0。', False, '负数按定义小于 0，例如－1＜0。'),
        ('12 能被 3 整除。', True, '12÷3＝4，没有余数，所以能被 3 整除。'),
        ('15 是 2 的倍数。', False, '15÷2＝7 余 1，不能被 2 整除，所以不是 2 的倍数。'),
        ('一个数加上 0，结果仍是原来的数。', True, '0 是加法的单位元，任意数 a 都满足 a＋0＝a。'),
        ('8÷2＝2。', False, '8÷2＝4，结果不是 2。'),
        ('3 的平方等于 9。', True, '3²＝3×3＝9。'),
        ('所有偶数都是 4 的倍数。', False, '2 是偶数但不是 4 的倍数；一个反例就可以否定“所有”的说法。'),
        ('若 a＝b 且 b＝c，则 a＝c。', True, '相等关系具有传递性，所以由 a＝b 和 b＝c 可得 a＝c。'),
    ]
    return [{
        'kind': 'judgment', 'stem': stem,
        'options': [{'key': 'A', 'text': '正确'}, {'key': 'B', 'text': '错误'}],
        'answer': ['A' if correct else 'B'], 'explanation': explanation,
    } for stem, correct, explanation in cases]


def build_bank():
    questions = single_questions() + multiple_questions() + judgment_questions()
    for number, question in enumerate(questions, 1):
        question['number'] = number
        question['id'] = f'{BANK_ID}:{number}'
    return {'id': BANK_ID, 'title': TITLE, 'source_name': '内置测试题库',
            'question_count': 75, 'single_count': 45, 'multiple_count': 15,
            'judgment_count': 15, 'questions': questions}


def validate(bank):
    questions = bank['questions']
    assert len(questions) == 75
    assert [q['kind'] for q in questions] == ['single'] * 45 + ['multiple'] * 15 + ['judgment'] * 15
    assert [q['number'] for q in questions] == list(range(1, 76))
    assert len({q['id'] for q in questions}) == 75
    assert len({q['stem'] for q in questions}) == 75, 'Duplicate question stem'
    for question in questions:
        options = question['options']
        keys = [option['key'] for option in options]
        assert keys == (list('AB') if question['kind'] == 'judgment' else list(LETTERS))
        assert len(set(option['text'] for option in options)) == len(options)
        assert question['answer'] and set(question['answer']) <= set(keys)
        assert len(question['answer']) == len(set(question['answer']))
        assert question['stem'].strip() and question['explanation'].strip()
        if question['kind'] == 'multiple':
            assert 2 <= len(question['answer']) <= 4
        else:
            assert len(question['answer']) == 1
        if question['kind'] == 'judgment':
            assert [option['text'] for option in options] == ['正确', '错误']
    assert Counter(q['answer'][0] for q in questions[:45]) == dict.fromkeys(LETTERS, 9)
    assert {len(q['answer']) for q in questions[45:60]} == {2, 3, 4}
    assert {q['answer'][0] for q in questions[60:]} == {'A', 'B'}


def write_docx(path, bank):
    paragraphs = [TITLE, '45 道单选题、15 道多选题、15 道判断题。仅用于拾题功能验证。']
    headings = {'single': '一、单选题', 'multiple': '二、多选题', 'judgment': '三、判断题'}
    previous_kind = None
    for question in bank['questions']:
        if question['kind'] != previous_kind:
            paragraphs.append(headings[question['kind']])
            previous_kind = question['kind']
        paragraphs.append(f"{question['number']}. {question['stem']}")
        paragraphs.extend(f"{option['key']}. {option['text']}" for option in question['options'])
        paragraphs.append('标准答案：' + ''.join(question['answer']))
        paragraphs.append('解析：' + question['explanation'])
    body = ''.join('<w:p><w:r><w:t xml:space="preserve">' + escape(text) + '</w:t></w:r></w:p>' for text in paragraphs)
    document = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body +
                '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>'
                '</w:body></w:document>')
    files = {
        '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        '_rels/.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
        'word/document.xml': document,
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(path, 'w') as archive:
        for name, value in files.items():
            ElementTree.fromstring(value)
            entry = ZipInfo(name, (2020, 1, 1, 0, 0, 0))
            entry.compress_type = ZIP_DEFLATED
            archive.writestr(entry, value.encode('utf-8'))
    with ZipFile(path) as archive:
        assert archive.testzip() is None
        document_root = ElementTree.fromstring(archive.read('word/document.xml'))
        ns = {'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
        recovered = [''.join(p.itertext()) for p in document_root.findall('.//w:p', ns)]
        assert recovered == paragraphs
        assert sum(text.startswith('标准答案：') for text in recovered) == 75
        assert sum(text.startswith('解析：') for text in recovered) == 75


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--docx', type=Path, default=Path('/tmp/shiti-test-75.docx'))
    args = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    bank = build_bank()
    validate(bank)
    payload = json.dumps(bank, ensure_ascii=False, indent=2) + '\n'
    fixture = root / 'tests/fixtures/builtin-test-75.json'
    fixture.parent.mkdir(parents=True, exist_ok=True)
    fixture.write_text(payload, encoding='utf-8')
    (root / 'static/builtin-test-bank.js').write_text(
        '// Explicitly requested local test bank. Regenerate with scripts/generate-test-bank.py.\n'
        'window.ShitiBuiltinBank = ' + payload.rstrip() + ';\n', encoding='utf-8')
    write_docx(args.docx, bank)
    print('Validated: 45 single + 15 multiple + 15 judgment = 75 unique questions.')
    print('Single answers: A/B/C/D/E = 9 each; multi answers cover 2/3/4 choices; judgment: 8 true / 7 false.')
    print(root / 'static/builtin-test-bank.js')
    print(fixture)
    print(args.docx)


if __name__ == '__main__':
    main()
