import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ApiKeyInsert, type ApiKeyRow, supabase } from "@/supabase/client";
import useBoundStore from "@/stores/useBoundStore";
import { queryKeys } from "./queryKeys";

// Returned by useCreateApiKey. Includes the plaintext `key` which is only
// visible at creation time — after this, only key_encrypted (HMAC) is stored.
export type CreatedApiKey = ApiKeyRow & { key: string };

export function useApiKeys() {
  const userId = useBoundStore((state) => state.ui.user?.id);
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.apiKeys.all(orgId),
    queryFn: async () =>
      await supabase
        .from("api_keys")
        .select()
        .eq("organization_id", orgId!)
        .order("created_at", { ascending: false })
        .throwOnError(),
    enabled: !!userId && !!orgId,
    select: (data) => data.data as ApiKeyRow[],
  });
}

export function useApiKey(id: string) {
  const userId = useBoundStore((state) => state.ui.user?.id);
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useQuery({
    queryKey: queryKeys.apiKeys.detail(orgId, id),
    queryFn: async () =>
      await supabase
        .from("api_keys")
        .select()
        .eq("id", id)
        .eq("organization_id", orgId!)
        .single()
        .throwOnError(),
    enabled: !!userId && !!orgId,
    select: (data) => data.data as ApiKeyRow,
    experimental_prefetchInRender: true,
  });
}

export function useCreateApiKey() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (
      data: Omit<ApiKeyInsert, "key_encrypted" | "organization_id">,
    ): Promise<CreatedApiKey> => {
      if (!orgId) throw new Error("No active organization");

      // Generate plaintext client-side and send it to the RPC, which HMACs it
      // for storage. The plaintext is returned ONCE so the UI can show it to
      // the user — after this RPC call it cannot be recovered.
      const key = `sk_${crypto.randomUUID().replace(/-/g, "")}`;

      const { data: rows } = await supabase
        .rpc("create_api_key", {
          p_organization_id: orgId,
          p_role: data.role ?? "member",
          p_name: data.name,
          p_plaintext: key,
        })
        .throwOnError();

      const row = rows?.[0];
      if (!row) throw new Error("create_api_key returned no row");

      // Surface plaintext under `key` for the UI; callers should show and
      // copy it immediately (it is not stored in the DB).
      return { ...(row as unknown as ApiKeyRow), key };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.apiKeys.all(orgId) });
      queryClient.setQueryData(
        queryKeys.apiKeys.detail(orgId, data.id),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (old: any) => old ? { ...old, data } : { data, error: null },
      );
    },
  });
}

export function useDeleteApiKey() {
  const queryClient = useQueryClient();
  const orgId = useBoundStore((state) => state.ui.activeOrgId);

  return useMutation({
    mutationFn: async (id: string) => {
      if (!orgId) throw new Error("No active organization");

      await supabase.from("api_keys").delete().eq("id", id).throwOnError();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.apiKeys.all(orgId) });
    },
  });
}
