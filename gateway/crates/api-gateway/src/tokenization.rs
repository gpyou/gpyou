use anyhow::Result;
#[cfg(feature = "gpt")]
use tiktoken_rs::cl100k_base;

/// Count tokens for request messages and output text.
/// For v1 we use tiktoken (cl100k_base) for GPT-like models when feature `gpt` is enabled,
/// otherwise we approximate 4 chars per token.
pub fn count_prompt_tokens(_model: &str, text: &str) -> Result<usize> {
    #[cfg(feature = "gpt")]
    {
        // If you want to gate by model name, inspect `_model` here.
        let bpe = cl100k_base()?;
        return Ok(bpe.encode_with_special_tokens(text).len());
    }
    Ok((text.chars().count().max(1) + 3) / 4)
}

pub fn count_output_tokens(model: &str, text: &str) -> Result<usize> {
    count_prompt_tokens(model, text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn count_prompt_tokens_approximates_by_chars() {
        // Empty text should count as one token
        assert_eq!(count_prompt_tokens("gpt-3.5", "").unwrap(), 1);
        // Four characters fall within one token
        assert_eq!(count_prompt_tokens("gpt-3.5", "abcd").unwrap(), 1);
        // Five characters require two tokens
        assert_eq!(count_prompt_tokens("gpt-3.5", "abcde").unwrap(), 2);
    }

    #[test]
    fn count_output_tokens_delegates_to_prompt_counter() {
        let text = "hello world";
        let prompt = count_prompt_tokens("gpt-3.5", text).unwrap();
        let output = count_output_tokens("gpt-3.5", text).unwrap();
        assert_eq!(prompt, output);
    }
}

