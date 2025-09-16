package studio

import (
    "strings"
    "github.com/gpyou/relay/internal/types"
)

// BuildStudioAssign constructs a scheduler request for Studio jobs.
// kind should be one of: "image.generate", "image.upscale", "video.generate".
// It will be normalized under the "studio" namespace for scoring/pricing.
func BuildStudioAssign(jobID, model, kind, region string, allowHedge bool) types.ScheduleChatRequest {
    k := strings.TrimSpace(strings.ToLower(kind))
    // normalize to studio.* namespace recognized by scheduler pricing path
    if !strings.HasPrefix(k, "studio.") {
        switch k {
        case "image.generate", "image.upscale", "video.generate":
            k = "studio." + k
        default:
            k = "studio.generic"
        }
    }
    return types.ScheduleChatRequest{
        JobID: jobID,
        Region: region,
        Kind: k,
        Model: model,
        Priority: "standard",
        MinVRAMGB: 0,
        GPUCount: 1,
        CacheKeys: []string{strings.ToLower(model)},
        AllowHedge: allowHedge,
    }
}

