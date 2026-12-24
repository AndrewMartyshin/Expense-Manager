import { useState } from 'react';
import { formatMoney as money } from './model';
import type { SummaryItem } from './model';
import { Dialog } from './TransactionDialogs';

type Props = { items: SummaryItem[]; categoryName: (code: string) => string };

function totals({ items, categoryName }: Props) {
  let income = 0, spent = 0;
  let top: SummaryItem | undefined;
  for (const item of items) {
    if (item.category.startsWith('opening_')) continue;
    if (item.type === 'income') income += item.amount_minor;
    else {
      spent += item.amount_minor;
      if (!top || item.amount_minor > top.amount_minor) top = item;
    }
  }
  const largest = top ? '«' + categoryName(top.category) + '» — ' + money(top.amount_minor) : '';
  return { income, spent, net: income - spent, top, largest };
}

type Stats = ReturnType<typeof totals>;

function advice({ income, spent, net, largest }: Stats) {
  if (!income && !spent) return 'За выбранный период нет доходов и расходов. Попробуйте выбрать другие даты.';
  if (!income) return 'Вы потратили ' + money(spent) + '. Доходов за этот период нет. Проверьте, все ли поступления записаны.';
  if (!spent) return 'Вы получили ' + money(income) + '. Расходов пока нет. Если покупки уже были, добавьте их для точного расчёта.';
  if (net < 0) return 'Расходы превысили доходы на ' + money(-net) + '. Проверьте, какие траты можно сократить. Самая крупная статья — ' + largest + '.';
  if (!net) return 'Вы вышли в ноль. Все ' + money(income) + ' дохода ушли на расходы. Попробуйте отложить часть следующего поступления.';
  if (net * 10 <= income) return 'На расходы ушло не меньше 90% дохода. Осталось ' + money(net) + '. Самая крупная статья расходов — ' + largest + '.';
  if (net * 2 >= income) return 'Вы сохранили не меньше половины дохода! Из ' + money(income) + ' у вас осталось ' + money(net) + '.';
  return 'Вы приумножили свой капитал на ' + money(net) + '. Получили ' + money(income) + ', потратили ' + money(spent) + '.';
}

export function Advisor(props: Props) {
  return (
    <section className="panel advisor" aria-labelledby="advisor-title">
      <h2 id="advisor-title">Финансовый советник</h2>
      <p aria-live="polite">{advice(totals(props))}</p>
      {props.items.some(item => item.category.startsWith('opening_')) &&
        <small className="muted">Начальные остатки не учитываются.</small>}
    </section>
  );
}

function persona({ income, spent, net, top }: Stats) {
  if (!income && !spent) return ['Хранитель сейфа', 'В сейфе только начальные остатки. Сюжет пока засекречен.', '  _______  \n | [ O ] | \n |___o___| '];
  if (!spent) return ['Дракон вкладов', 'Золото поступает. Кнопку расходов охраняет дракон.', '  /|   |\\  \n ( ^   ^ ) \n  >  $  <  '];
  if (!income) return ['Ниндзя поступлений', 'Расходы на виду, а доходы освоили технику невидимости.', '   _____   \n  / -.- \\__\n  \\#####/  '];
  if (net === 0 || Math.abs(net) * 100 <= income)
    return ['Канатоходец бюджета', 'Доходы и расходы идут нога в ногу. Страховка в комплект не входит.', '    _o_    \n    /|     \n----/->----'];
  if (net < 0) return ['Маг обратного кэшбэка', 'Деньги исчезают, а чеки остаются. Заклинание отмены пока в разработке.', '     *     \n    / \\    \n   / * \\   \n _/_____\\_ '];
  if (net * 2 >= income) return ['Хомяк стратегический', 'Половина дохода или больше осталась в запасе. Щёки уже просят второй сейф.', ' (\\___/) \n ( o.o ) \n (>$ $<) '];
  if (top && top.amount_minor * 2 >= spent)
    return ['Босс одной категории', 'Одна статья забрала как минимум половину расходов. Остальные пришли на подтанцовку.', ' \\|/ \\|/ \n [=====] \n ( -.- ) '];
  return ['Кот на позитивном балансе', 'Все счета проверены лапой. Остаток положительный, можно мурчать.', ' /\\_/\\ \n( ^.^ )\n > $ < '];
}

const title = 'Моё финансовое альтерэго в 2026';

export function YearReview(props: Props & { count: number }) {
  const [open, setOpen] = useState(false);
  const stats = totals(props);
  const [name, joke, art] = persona(stats);
  return (
    <>
      <button className="year-trigger" onClick={() => setOpen(true)} type="button">
        <span aria-hidden="true">
          <svg width="38" height="42" viewBox="0 0 40 44">
            <path fill="#ffdf86" d="M18 33h4v8h-4z"/>
            <path fill="#5fd29b" d="M20 5 9 19h5L5 29h6L2 37h36l-9-8h6l-9-10h5Z"/>
            <path fill="#ffda66" d="M20 0l1.8 4 4.2.5-3 3 .8 4-3.8-2-3.8 2 .8-4-3-3 4.2-.5Z"/>
            <circle cx="17" cy="16" r="2" fill="#fff"/>
            <circle cx="24" cy="24" r="2.5" fill="#ff786b"/>
            <circle cx="14" cy="31" r="2" fill="#ffda66"/>
          </svg>
        </span>{title}
      </button>
      {open && (
        <Dialog title={title} busy={false} onClose={() => setOpen(false)}>
          <div className="year-persona">
            <pre aria-hidden="true">{art}</pre>
            <h3>{name}</h3>
            <p>{joke}</p>
          </div>
          <dl className="year-numbers">
            <div><dt>Операций за год</dt><dd>{props.count}</dd></div>
            <div><dt>Доходы</dt><dd>{money(stats.income)}</dd></div>
            <div><dt>Расходы</dt><dd>{money(stats.spent)}</dd></div>
            <div><dt>Разница</dt><dd>{money(stats.net)}</dd></div>
          </dl>
          {stats.largest && <p>Больше всего расходов в категории {stats.largest}.</p>}
          <small className="muted">Суммы за 2026 год без начальных остатков и переводов.</small>
          <div className="actions dialog-actions">
            <button type="button" className="button primary" onClick={() => setOpen(false)}>Закрыть</button>
          </div>
        </Dialog>
      )}
    </>
  );
}
