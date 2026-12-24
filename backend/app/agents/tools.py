import ast
from datetime import datetime, timezone
import operator
import re
from typing import Any, Callable, Dict, List

from langchain_core.tools import StructuredTool
from pydantic import BaseModel, Field


# --- Safe AST Math Evaluator (No eval/exec) ---
_BINARY_OPS: Dict[type, Callable[[float, float], float]] = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.Pow: operator.pow,
    ast.Mod: operator.mod,
}
_UNARY_OPS: Dict[type, Callable[[float], float]] = {
    ast.UAdd: operator.pos,
    ast.USub: operator.neg,
}


def _eval_math_node(node: ast.AST) -> float:
    if isinstance(node, ast.Expression):
        return _eval_math_node(node.body)
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        return float(node.value)
    if isinstance(node, ast.BinOp) and type(node.op) in _BINARY_OPS:
        left = _eval_math_node(node.left)
        right = _eval_math_node(node.right)
        if isinstance(node.op, ast.Pow) and abs(right) > 100:
            raise ValueError("Exponent out of safe range (-100 to 100)")
        return float(_BINARY_OPS[type(node.op)](left, right))
    if isinstance(node, ast.UnaryOp) and type(node.op) in _UNARY_OPS:
        return float(_UNARY_OPS[type(node.op)](_eval_math_node(node.operand)))
    raise ValueError("Unsupported or unsafe expression element")


class CalculatorInput(BaseModel):
    expression: str = Field(
        ...,
        min_length=1,
        max_length=120,
        description="Arithmetic expression using numbers and + - * / ** % parentheses only",
    )


class TextSummariserInput(BaseModel):
    text: str = Field(..., min_length=1, max_length=8000, description="Source text to condense")
    max_sentences: int = Field(default=3, ge=1, le=8, description="Maximum sentences to keep")


class StructuredExtractorInput(BaseModel):
    text: str = Field(..., min_length=1, max_length=8000, description="Text to extract metrics and fields from")


class DateTimeFormatterInput(BaseModel):
    iso_timestamp: str = Field(
        default="",
        max_length=64,
        description="Optional ISO-8601 timestamp; leaves empty for current UTC time",
    )
    output_format: str = Field(
        default="%Y-%m-%d %H:%M:%S UTC",
        max_length=64,
        description="strftime output format string",
    )


def run_calculator(expression: str) -> str:
    """Safely evaluate a basic arithmetic expression."""
    cleaned = expression.strip()
    if not cleaned:
        raise ValueError("Expression cannot be empty")
    tree = ast.parse(cleaned, mode="eval")
    result = _eval_math_node(tree)
    if result.is_integer():
        return str(int(result))
    return str(round(result, 6))


def run_text_summariser(text: str, max_sentences: int = 3) -> str:
    """Extractive deterministic summary and word statistics for bounded text."""
    cleaned = " ".join(text.split())
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", cleaned) if s.strip()]
    selected = sentences[:max_sentences] if sentences else [cleaned[:280]]
    word_count = len(cleaned.split())
    return f"Summary ({word_count} words, {len(sentences)} sentences): " + " ".join(selected)


def run_structured_extractor(text: str) -> Dict[str, Any]:
    """Extract numeric values, URLs, emails, and key:value pairs safely."""
    numbers = re.findall(r"-?\d+(?:\.\d+)?%?", text)[:25]
    urls = re.findall(r"https?://[^\s,;]+", text)[:10]
    emails = re.findall(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", text)[:10]
    kv_pairs: Dict[str, str] = {}
    for line in text.splitlines()[:30]:
        if ":" in line and len(line) <= 160:
            k, v = line.split(":", 1)
            if 1 <= len(k.strip()) <= 40 and v.strip():
                kv_pairs[k.strip()] = v.strip()
    return {
        "numbers": numbers,
        "urls": urls,
        "emails": emails,
        "key_values": kv_pairs,
    }


def run_datetime_formatter(
    iso_timestamp: str = "",
    output_format: str = "%Y-%m-%d %H:%M:%S UTC",
) -> str:
    """Format an ISO timestamp or return current UTC formatted time."""
    if not iso_timestamp.strip():
        dt = datetime.now(timezone.utc)
    else:
        raw = iso_timestamp.strip().replace("Z", "+00:00")
        dt = datetime.fromisoformat(raw)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        dt = dt.astimezone(timezone.utc)
    return dt.strftime(output_format)


def _build_tool_catalog() -> Dict[str, StructuredTool]:
    return {
        "calculator": StructuredTool.from_function(
            func=run_calculator,
            name="calculator",
            description="Safely evaluate arithmetic expressions (+, -, *, /, **, %).",
            args_schema=CalculatorInput,
        ),
        "text_summariser": StructuredTool.from_function(
            func=run_text_summariser,
            name="text_summariser",
            description="Extract a concise multi-sentence summary and word count from text.",
            args_schema=TextSummariserInput,
        ),
        "structured_extractor": StructuredTool.from_function(
            func=run_structured_extractor,
            name="structured_extractor",
            description="Extract numbers, URLs, emails, and key-value pairs from text.",
            args_schema=StructuredExtractorInput,
        ),
        "datetime_formatter": StructuredTool.from_function(
            func=run_datetime_formatter,
            name="datetime_formatter",
            description="Format an ISO-8601 timestamp or retrieve current UTC date/time.",
            args_schema=DateTimeFormatterInput,
        ),
    }


ROLE_TOOL_ALLOWLIST: Dict[str, List[str]] = {
    "Research": ["text_summariser", "structured_extractor", "calculator", "datetime_formatter"],
    "Coding": ["calculator", "structured_extractor", "datetime_formatter"],
    "Security": ["text_summariser", "structured_extractor", "datetime_formatter"],
    "Financial": ["calculator", "structured_extractor", "text_summariser", "datetime_formatter"],
    "Coordinator": ["text_summariser", "structured_extractor", "datetime_formatter"],
}


def get_tools_for_role(role: str) -> List[StructuredTool]:
    """Return validated LangChain StructuredTools permitted for a given agent role."""
    catalog = _build_tool_catalog()
    allowed_names = ROLE_TOOL_ALLOWLIST.get(role, ["datetime_formatter", "structured_extractor"])
    return [catalog[name] for name in allowed_names if name in catalog]


def execute_controlled_tool(
    tool_name: str,
    tool_args: Dict[str, Any],
    allowed_tools: List[StructuredTool],
) -> Dict[str, Any]:
    """Execute a tool strictly from the role-allowed registry with input/output validation."""
    tool_map = {t.name: t for t in allowed_tools}
    tool = tool_map.get(tool_name)
    if tool is None:
        return {
            "tool": tool_name,
            "status": "rejected",
            "error": f"Tool '{tool_name}' is not permitted for this agent role",
        }
    try:
        output = tool.invoke(tool_args)
        return {
            "tool": tool_name,
            "status": "success",
            "input": tool_args,
            "output": str(output)[:1500],
        }
    except Exception as exc:
        return {
            "tool": tool_name,
            "status": "error",
            "input": tool_args,
            "error": str(exc)[:300],
        }
