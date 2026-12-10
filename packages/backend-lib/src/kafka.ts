import {
  Kafka,
  KafkaConfig,
  Partitioners,
  Producer,
  ProducerConfig,
  SASLOptions,
} from "kafkajs";

import config from "./config";
import logger from "./logger";

let KAFKA: Kafka | null = null;
let ADMIN_KAFKA: Kafka | null = null;

export function kafka(): Kafka {
  const {
    kafkaUsername,
    kafkaPassword,
    kafkaBrokers,
    kafkaSsl,
    kafkaSaslMechanism,
  } = config();

  const sasl: SASLOptions | undefined =
    kafkaUsername && kafkaPassword
      ? {
          mechanism: kafkaSaslMechanism,
          username: kafkaUsername,
          password: kafkaPassword,
        }
      : undefined;

  if (!KAFKA) {
    const kafkaConfig: KafkaConfig = {
      clientId: "dittofeed",
      brokers: kafkaBrokers,
      ssl: kafkaSsl,
      sasl,
    };
    logger().debug({ kafkaConfig }, "Initializing Kafka client");
    KAFKA = new Kafka(kafkaConfig);
  }
  return KAFKA;
}

export function adminKafka(): Kafka {
  const {
    kafkaUsername,
    kafkaPassword,
    kafkaBrokers,
    kafkaSsl,
    kafkaSaslMechanism,
    kafkaEnableAdminSasl,
  } = config();

  const sasl: SASLOptions | undefined =
    kafkaEnableAdminSasl && kafkaUsername && kafkaPassword
      ? {
          mechanism: kafkaSaslMechanism,
          username: kafkaUsername,
          password: kafkaPassword,
        }
      : undefined;

  if (!ADMIN_KAFKA) {
    const kafkaConfig: KafkaConfig = {
      clientId: "dittofeed-admin",
      brokers: kafkaBrokers,
      ssl: kafkaSsl,
      sasl,
    };
    logger().debug({ kafkaConfig }, "Initializing Admin Kafka client");
    ADMIN_KAFKA = new Kafka(kafkaConfig);
  }
  return ADMIN_KAFKA;
}

export function kafkaAdmin() {
  return adminKafka().admin();
}

export const kafkaProducerConfig: ProducerConfig = {
  createPartitioner: Partitioners.DefaultPartitioner,
};

let KAFKA_PRODUCER: null | Producer = null;
let KAFKA_PRODUCER_PROMISE: Promise<Producer> | null = null;

export async function kafkaProducer(): Promise<Producer> {
  if (KAFKA_PRODUCER) {
    return KAFKA_PRODUCER;
  }
  if (!KAFKA_PRODUCER_PROMISE) {
    KAFKA_PRODUCER_PROMISE = (async () => {
      const producer = kafka().producer(kafkaProducerConfig);
      await producer.connect();
      KAFKA_PRODUCER = producer;
      return producer;
    })().catch((err: unknown) => {
      KAFKA_PRODUCER_PROMISE = null;
      throw err;
    });
  }
  return KAFKA_PRODUCER_PROMISE;
}
