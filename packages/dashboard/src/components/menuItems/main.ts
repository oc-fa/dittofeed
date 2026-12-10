import {
  ApiOutlined,
  AutoStoriesOutlined,
  BarChartOutlined,
  BoltOutlined,
  BookOutlined,
  CampaignOutlined,
  GroupsOutlined,
  InboxOutlined,
  LanOutlined,
  MailOutlineOutlined,
  ManageAccountsOutlined,
  MenuBookOutlined,
  OutboxOutlined,
  PeopleOutlined,
  PersonOutlined,
} from "@mui/icons-material";

import { MenuItemGroup } from "./types";

// ==============================|| MENU ITEMS ||============================== //

const menuItems: { items: MenuItemGroup[] } = {
  items: [
    {
      id: "reporting",
      title: "Reporting",
      type: "group",
      children: [
        {
          id: "analysis",
          title: "Analysis",
          type: "item",
          url: "/analysis/overview",
          icon: BarChartOutlined,
          description: "Analyze metrics across your entire workspace.",
        },
        {
          id: "deliveries",
          title: "Deliveries",
          type: "item",
          url: "/deliveries",
          icon: InboxOutlined,
          description: "See which messages were delivered to which users.",
        },
      ],
    },
    {
      id: "messaging",
      title: "Messaging",
      type: "group",
      children: [
        {
          id: "journeys",
          title: "Journeys",
          type: "item",
          url: "/journeys",
          icon: LanOutlined,
          description: "View and, create, and edit user journeys.",
        },
        {
          id: "messages",
          title: "Message Templates",
          type: "item",
          url: "/templates",
          icon: BookOutlined,
          description: "View, create, and edit message templates.",
        },
        {
          id: "broadcasts",
          title: "Broadcasts",
          type: "item",
          url: "/broadcasts",
          icon: CampaignOutlined,
          description: "Broadcast one off messages to users.",
        },
        {
          id: "email-channels",
          title: "Email Channels",
          type: "item",
          url: "/email-channels",
          icon: OutboxOutlined,
          description:
            "Manage multiple outbound email accounts and Day 1–30 IP warming schedules.",
        },
      ],
    },
    {
      id: "audience",
      title: "Audience",
      type: "group",
      children: [
        {
          id: "people",
          title: "Users",
          type: "item",
          url: "/users",
          icon: PersonOutlined,
          description: "View users, and their histories.",
        },
        {
          id: "segments",
          title: "Segments",
          type: "item",
          url: "/segments",
          icon: GroupsOutlined,
          description: "View, create, and edit segments.",
        },
        {
          id: "user-properties",
          title: "User Properties",
          type: "item",
          url: "/user-properties",
          icon: ManageAccountsOutlined,
          description:
            "Manage the properties which are recorded and computed for users.",
        },
        {
          id: "subscription-groups",
          title: "Subscription Groups",
          type: "item",
          url: "/subscription-groups",
          icon: PeopleOutlined,
          description: "Manage subscription groups of users.",
        },
        {
          id: "events",
          title: "Events",
          type: "item",
          url: "/events",
          icon: BoltOutlined,
          description: "View user events.",
        },
      ],
    },
    {
      id: "support",
      title: "Support",
      type: "group",
      children: [
        {
          id: "documentation",
          title: "Documentation",
          type: "item",
          url: "https://docs.dittofeed.com",
          icon: MenuBookOutlined,
          external: true,
          description:
            "Documentation with instructions and guidelines on how to use Dittofeed.",
        },
        {
          id: "user-guide",
          title: "User Guide",
          type: "item",
          url: "/user-guide/introduction",
          icon: AutoStoriesOutlined,
          description:
            "In-app guide covering Dittofeed workspace resources, journeys, segments, templates, and more.",
        },
        {
          id: "api-reference",
          title: "API Reference",
          type: "item",
          url: "/api-reference/endpoints/apps/identify",
          icon: ApiOutlined,
          description:
            "Interactive Dittofeed REST API reference for all endpoints.",
        },
        {
          id: "mailpit",
          title: "Mailpit",
          type: "item",
          url: "http://localhost:8026/",
          icon: MailOutlineOutlined,
          external: true,
          description: "Open local Mailpit web inbox to inspect test emails.",
        },
      ],
    },
  ],
};

export default menuItems;
