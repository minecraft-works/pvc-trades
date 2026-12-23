Feature: Exchange rates
  As a trader
  I want to type an amount of one currency and see what it is worth in every other
  So that I never have to work out an exchange rate myself

  Background:
    Given shops trade netherite, diamonds, emeralds and Bb coins with each other
    When I open the exchange rates dialog

  Scenario: One diamond, priced in every other currency, the most valuable first
    Then the calculator asks what 1 "Diamond" is worth when "Buying"
    And the side is explained as "what shops ask for 1 Diamond"
    And the rates read:
      | Currency        | Worth            |
      | Netherite ingot | 1 per 72 Diamond |
      | Diamond block   | 1 per 9 Diamond  |
      | Emerald block   | 16.7             |
      | Emerald         | 150              |
      | Bb coin         | 8                |
    And "Bb coin" is listed apart, under the core currencies

  Scenario: Selling shows what shops pay, and a dash where no shop pays
    When I choose "Selling"
    Then the side is explained as "what shops pay for 1 Diamond"
    And the rates read:
      | Currency        | Worth             |
      | Netherite ingot | 1 per 144 Diamond |
      | Diamond block   | 1 per 9 Diamond   |
      | Emerald block   | 16                |
      | Emerald         | 144               |
      | Bb coin         | —                 |
    And "Bb coin" is muted, as no shop pays it

  Scenario: Changing the amount changes every row, and a screen reader hears the first two
    When I type the amount 9
    Then the rates read:
      | Currency        | Worth            |
      | Netherite ingot | 1 per 72 Diamond |
      | Diamond block   | 1                |
      | Emerald block   | 150              |
      | Emerald         | 1,350            |
      | Bb coin         | 72               |
    And a screen reader hears the rates "Buying: 9 Diamond is worth 1 Netherite ingot for every 72 Diamond, 1 Diamond block"

  Scenario: Values below 1 read the other way round, never as long decimals
    Then "Netherite ingot" reads "1 per 72 Diamond", explained as "1 Netherite ingot for every 72 Diamond"
    When I type the amount 36
    Then "Netherite ingot" reads "½"

  # "1 per 72 Diamond" is one line, as an amount is: the list holds still while the amount is typed
  Scenario: The rows keep their height whichever way their values read
    Then typing the amounts "36, 9, 100, 1" never changes a rate row's height

  Scenario: Tapping a currency makes it the source and keeps the amount
    When I type the amount 2
    And I tap "Netherite ingot"
    Then the calculator asks what 2 "Netherite ingot" is worth when "Buying"
    And the rates read:
      | Currency      | Worth   |
      | Diamond block | 32      |
      | Diamond       | 288     |
      | Emerald block | ≈4,800  |
      | Emerald       | ≈43,200 |
      | Bb coin       | ≈2,304  |
    When I choose "Selling"
    Then the rates read:
      | Currency      | Worth   |
      | Diamond block | 16      |
      | Diamond       | 144     |
      | Emerald block | ≈2,304  |
      | Emerald       | ≈20,736 |
      | Bb coin       | —       |

  Scenario: An estimate is marked and its tooltip says what it goes through
    When I tap "Netherite ingot"
    Then the value in "Emerald" is an estimate through "Diamond"

  Scenario: On a phone the calculator fits the screen
    When I view the dialog on a phone 390 pixels wide
    Then nothing in the exchange rates dialog scrolls sideways
    And the amount opens the number keypad
