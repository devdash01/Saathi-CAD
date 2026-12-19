import React, { useState, useRef } from 'react';

interface CalculatorDisguiseProps {
  onExitDisguise: () => void;
}

type Operator = '+' | '−' | '×' | '÷' | null;

/**
 * Fully functional Calculator Disguise screen for Quick Exit.
 * Zero emergency branding, zero audio output, zero vibration.
 * Discreet re-entry: press "=" after entering 181, long-press "=", or triple-tap display.
 */
export const CalculatorDisguise: React.FC<CalculatorDisguiseProps> = ({ onExitDisguise }) => {
  const [display, setDisplay] = useState('0');
  const [storedValue, setStoredValue] = useState<number | null>(null);
  const [operator, setOperator] = useState<Operator>(null);
  const [resetOnNext, setResetOnNext] = useState(false);
  const [expression, setExpression] = useState('');

  const longPressTimerRef = useRef<number | null>(null);
  const tapCountRef = useRef(0);
  const tapTimerRef = useRef<number | null>(null);

  const compute = (a: number, b: number, op: Operator): number => {
    switch (op) {
      case '+': return a + b;
      case '−': return a - b;
      case '×': return a * b;
      case '÷': return b === 0 ? NaN : a / b;
      default: return b;
    }
  };

  const formatResult = (val: number): string => {
    if (!Number.isFinite(val)) return 'Error';
    const rounded = Math.round(val * 1e10) / 1e10;
    const str = String(rounded);
    return str.length > 12 ? rounded.toExponential(6) : str;
  };

  const handleDigit = (digit: string) => {
    if (display === 'Error') {
      setDisplay(digit);
      setResetOnNext(false);
      return;
    }
    if (resetOnNext) {
      setDisplay(digit === '.' ? '0.' : digit);
      setResetOnNext(false);
      return;
    }
    if (digit === '.' && display.includes('.')) return;
    if (display === '0' && digit !== '.') {
      setDisplay(digit);
    } else if (display.length < 12) {
      setDisplay(display + digit);
    }
  };

  const handleClear = () => {
    setDisplay('0');
    setStoredValue(null);
    setOperator(null);
    setResetOnNext(false);
    setExpression('');
  };

  const handleBackspace = () => {
    if (resetOnNext || display === 'Error') {
      setDisplay('0');
      setResetOnNext(false);
      return;
    }
    setDisplay(display.length <= 1 ? '0' : display.slice(0, -1));
  };

  const handleToggleSign = () => {
    const val = parseFloat(display);
    if (!Number.isFinite(val) || val === 0) return;
    setDisplay(formatResult(-val));
  };

  const handlePercent = () => {
    const val = parseFloat(display);
    if (!Number.isFinite(val)) return;
    setDisplay(formatResult(val / 100));
  };

  const handleOperator = (nextOp: Operator) => {
    const currentVal = parseFloat(display);
    if (!Number.isFinite(currentVal)) return;

    if (storedValue !== null && operator && !resetOnNext) {
      const result = compute(storedValue, currentVal, operator);
      setStoredValue(result);
      setDisplay(formatResult(result));
      setExpression(`${formatResult(result)} ${nextOp}`);
    } else {
      setStoredValue(currentVal);
      setExpression(`${formatResult(currentVal)} ${nextOp}`);
    }
    setOperator(nextOp);
    setResetOnNext(true);
  };

  const handleEquals = () => {
    // Discreet code re-entry: 181 =
    if (operator === null && display === '181') {
      onExitDisguise();
      return;
    }

    if (storedValue === null || operator === null) return;
    const currentVal = parseFloat(display);
    if (!Number.isFinite(currentVal)) return;

    const result = compute(storedValue, currentVal, operator);
    setExpression(`${formatResult(storedValue)} ${operator} ${formatResult(currentVal)} =`);
    setDisplay(formatResult(result));
    setStoredValue(null);
    setOperator(null);
    setResetOnNext(true);
  };

  const startEqualsHold = () => {
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = window.setTimeout(() => {
      onExitDisguise();
    }, 1500);
  };

  const clearEqualsHold = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleDisplayTap = () => {
    tapCountRef.current += 1;
    if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    if (tapCountRef.current >= 3) {
      tapCountRef.current = 0;
      onExitDisguise();
      return;
    }
    tapTimerRef.current = window.setTimeout(() => {
      tapCountRef.current = 0;
    }, 650);
  };

  const btnStyle = (variant: 'num' | 'func' | 'op' | 'eq'): React.CSSProperties => {
    const base: React.CSSProperties = {
      height: '58px',
      borderRadius: '12px',
      border: 'none',
      fontSize: '1.22rem',
      fontWeight: variant === 'num' ? 500 : 600,
      cursor: 'pointer',
      fontFamily: 'Inter, -apple-system, sans-serif',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      userSelect: 'none',
      WebkitUserSelect: 'none'
    };
    if (variant === 'func') return { ...base, background: '#E5E7EB', color: '#1F2937' };
    if (variant === 'op') return { ...base, background: '#D1D5DB', color: '#111827' };
    if (variant === 'eq') return { ...base, background: '#374151', color: '#FFFFFF' };
    return { ...base, background: '#F9FAFB', color: '#111827', border: '1px solid #E5E7EB' };
  };

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        height: '100%',
        minHeight: '560px',
        width: '100%',
        background: '#FFFFFF',
        color: '#111827',
        padding: '18px 16px 20px',
        fontFamily: 'Inter, -apple-system, sans-serif'
      }}
      aria-label="Calculator"
    >
      {/* Neutral Calculator Top Row */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 4px' }}>
        <span style={{ fontSize: '0.9rem', fontWeight: 600, color: '#4B5563' }}>Calculator</span>
        <span style={{ fontSize: '0.72rem', color: '#9CA3AF' }}>Standard</span>
      </div>

      {/* Display Area (triple-tap discreetly restores) */}
      <div
        onClick={handleDisplayTap}
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'flex-end',
          alignItems: 'flex-end',
          padding: '18px 8px 14px',
          userSelect: 'none',
          cursor: 'default'
        }}
      >
        <div
          style={{
            minHeight: '22px',
            fontSize: '0.92rem',
            color: '#6B7280',
            marginBottom: '6px',
            fontVariantNumeric: 'tabular-nums'
          }}
        >
          {expression}
        </div>
        <div
          style={{
            fontSize: display.length > 9 ? '2.2rem' : '2.9rem',
            fontWeight: 500,
            color: '#111827',
            lineHeight: 1.05,
            wordBreak: 'break-all',
            textAlign: 'right',
            fontVariantNumeric: 'tabular-nums'
          }}
        >
          {display}
        </div>
      </div>

      {/* Keypad */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px' }}>
        <button type="button" style={btnStyle('func')} onClick={handleClear}>AC</button>
        <button type="button" style={btnStyle('func')} onClick={handleToggleSign}>±</button>
        <button type="button" style={btnStyle('func')} onClick={handlePercent}>%</button>
        <button type="button" style={btnStyle('op')} onClick={() => handleOperator('÷')}>÷</button>

        <button type="button" style={btnStyle('num')} onClick={() => handleDigit('7')}>7</button>
        <button type="button" style={btnStyle('num')} onClick={() => handleDigit('8')}>8</button>
        <button type="button" style={btnStyle('num')} onClick={() => handleDigit('9')}>9</button>
        <button type="button" style={btnStyle('op')} onClick={() => handleOperator('×')}>×</button>

        <button type="button" style={btnStyle('num')} onClick={() => handleDigit('4')}>4</button>
        <button type="button" style={btnStyle('num')} onClick={() => handleDigit('5')}>5</button>
        <button type="button" style={btnStyle('num')} onClick={() => handleDigit('6')}>6</button>
        <button type="button" style={btnStyle('op')} onClick={() => handleOperator('−')}>−</button>

        <button type="button" style={btnStyle('num')} onClick={() => handleDigit('1')}>1</button>
        <button type="button" style={btnStyle('num')} onClick={() => handleDigit('2')}>2</button>
        <button type="button" style={btnStyle('num')} onClick={() => handleDigit('3')}>3</button>
        <button type="button" style={btnStyle('op')} onClick={() => handleOperator('+')}>+</button>

        <button type="button" style={btnStyle('num')} onClick={handleBackspace} aria-label="Backspace">⌫</button>
        <button type="button" style={btnStyle('num')} onClick={() => handleDigit('0')}>0</button>
        <button type="button" style={btnStyle('num')} onClick={() => handleDigit('.')}>.</button>
        <button
          type="button"
          style={btnStyle('eq')}
          onClick={handleEquals}
          onMouseDown={startEqualsHold}
          onMouseUp={clearEqualsHold}
          onMouseLeave={clearEqualsHold}
          onTouchStart={startEqualsHold}
          onTouchEnd={clearEqualsHold}
          onTouchCancel={clearEqualsHold}
        >
          =
        </button>
      </div>
    </div>
  );
};
