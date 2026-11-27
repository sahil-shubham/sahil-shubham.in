import rss from "@astrojs/rss";
import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import { site } from "../data/site";

export const GET: APIRoute = async (context) => {
  const posts = await getCollection("posts", ({ data }) => !data.draft);
  posts.sort((a, b) => b.data.date.getTime() - a.data.date.getTime());

  return rss({
    title: site.name,
    description: site.description,
    site: context.site!,
    items: posts.map(({ id, data }) => ({
      link: `/posts/${id}/`,
      pubDate: data.date,
      title: data.title,
      description: data.description,
    })),
  });
};
