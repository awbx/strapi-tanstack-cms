/**
 * Keeps a crash in one part of a screen (the preview, a panel, a tab) from
 * taking the whole page down: that part shows what happened and a way to
 * try again, the rest (and the form being edited) stays. It resets by
 * itself when `resetKey` changes (e.g. the definition was edited).
 */
import * as React from 'react';

import { Box, Button, Flex, Typography } from '@strapi/design-system';
import { WarningCircle } from '@strapi/icons';

import { useT } from '../utils/i18n';

interface Props {
  /** What stopped working, e.g. "The preview stopped working". */
  label: string;
  children: React.ReactNode;
  resetKey?: unknown;
  /** An extra recovery action (e.g. reload the draft from the server). */
  action?: { label: string; onClick: () => void };
}

interface State {
  error: Error | null;
  key: unknown;
}

class Boundary extends React.Component<Props & { retry: string; details: string }, State> {
  state: State = { error: null, key: this.props.resetKey };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey !== state.key ? { error: null, key: props.resetKey } : null;
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(`[forms] ${this.props.label}`, error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <Box padding={4} background="danger100" hasRadius borderColor="danger200" borderStyle="solid" borderWidth="1px" role="alert">
        <Flex direction="column" alignItems="flex-start" gap={2}>
          <Flex gap={2}>
            <WarningCircle fill="danger600" aria-hidden />
            <Typography fontWeight="bold" textColor="danger700">
              {this.props.label}
            </Typography>
          </Flex>
          <Typography variant="pi" textColor="neutral800">
            {this.props.details}: {error.message}
          </Typography>
          <Flex gap={2}>
            <Button size="S" variant="secondary" onClick={() => this.setState({ error: null })}>
              {this.props.retry}
            </Button>
            {this.props.action && (
              <Button size="S" variant="tertiary" onClick={this.props.action.onClick}>
                {this.props.action.label}
              </Button>
            )}
          </Flex>
        </Flex>
      </Box>
    );
  }
}

export function ErrorBoundary(props: Props) {
  const { t } = useT();
  return <Boundary {...props} retry={t('boundary.retry', 'Try again')} details={t('boundary.details', 'Your changes are kept. Details')} />;
}
